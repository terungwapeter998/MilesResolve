// What a person does with evaluation records. Every write is checked again by the database (libs/evaluation/sql).
import { canonical, datasetProblems, type DatasetDocument, type EvalCase, type Capability } from "../domain/case.ts";
import { buildReport, type Item, type Report, type Review, type RunMeta } from "../domain/report.ts";
import { compare, gate, type Compared, type Decision, type Profile, type Regression } from "../domain/gate.ts";
import { cohen, fleiss, type Agreement } from "../domain/metrics.ts";

export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
export const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;
const allow = (tx: Tx, permission: string) => tx.query("SELECT app.require($1)", [permission]);

/** Creates the dataset if it is new, and a draft version holding the cases. An existing description is kept as it was. */
export async function register(tx: Tx, doc: DatasetDocument): Promise<{ version: number }> {
  const problems = datasetProblems(doc);
  if (problems.length) throw new Error(`dataset invalid:\n${problems.slice(0, 40).join("\n")}`);
  await allow(tx, "evaluation.approve");
  const known = rows<{ capability: string; split: string; classification: string }>(await tx.query(
    `SELECT capability, split, data_classification AS classification FROM app.eval_dataset WHERE name = $1`, [doc.name]))[0];
  if (known && (known.capability !== doc.capability || known.split !== doc.split || known.classification !== doc.dataClassification)) {
    throw new Error("a dataset keeps its capability, split and classification: register this under another name");
  }
  if (!known) {
    await tx.query(
      `INSERT INTO app.eval_dataset (tenant_id, name, capability, description, purpose, split, data_classification, provenance,
         collection_method, sampling, limitations, usage_restrictions, retention_days, owner)
       VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, app.current_principal())`,
      [doc.name, doc.capability, doc.description, doc.purpose, doc.split, doc.dataClassification, doc.provenance, doc.collectionMethod,
        doc.sampling, doc.limitations, doc.usageRestrictions ?? "none recorded", doc.retentionDays ?? null]);
  }
  const { version } = rows<{ version: number }>(await tx.query(
    `INSERT INTO app.eval_dataset_version (tenant_id, dataset, version, created_by)
     VALUES (app.current_tenant(), $1, 0, app.current_principal()) RETURNING version`, [doc.name]))[0]!;
  for (const c of doc.cases) {
    await tx.query(
      `INSERT INTO app.eval_case (tenant_id, dataset, version, case_id, body, sha256, input_sha256)
       VALUES (app.current_tenant(), $1, $2, $3, $4, '', '')`, [doc.name, version, c.id, JSON.stringify(c)]);
  }
  return { version };
}

export async function approveVersion(tx: Tx, dataset: string, version: number): Promise<{ fingerprint: string; cases: number }> {
  const done = rows<{ fingerprint: string; cases: number }>(await tx.query(
    `UPDATE app.eval_dataset_version SET status = 'approved' WHERE dataset = $1 AND version = $2 AND status = 'draft'
     RETURNING fingerprint, case_count AS cases`, [dataset, version]))[0];
  if (!done) throw new Error("no such draft version");
  return done;
}

export async function deprecateVersion(tx: Tx, dataset: string, version: number): Promise<void> {
  const done = rows(await tx.query(
    `UPDATE app.eval_dataset_version SET status = 'deprecated' WHERE dataset = $1 AND version = $2 AND status = 'approved' RETURNING 1`,
    [dataset, version]));
  if (done.length === 0) throw new Error("no such approved version");
}

export async function datasets(tx: Tx) {
  await allow(tx, "evaluation.read");
  return rows(await tx.query(
    `SELECT d.name, d.capability, d.split, d.data_classification AS classification, d.description, d.limitations, v.version, v.status,
            v.case_count AS cases, v.fingerprint
     FROM app.eval_dataset d JOIN app.eval_dataset_version v ON v.tenant_id = d.tenant_id AND v.dataset = d.name ORDER BY d.name, v.version`));
}

/** Whether this person may see the content of a dataset: held-out and adversarial content is not for prompt authors. */
export const maySee = async (tx: Tx, dataset: string): Promise<boolean> =>
  rows<{ may: boolean }>(await tx.query("SELECT app.eval_may_see($1) AS may", [dataset]))[0]!.may;

const stored = async (tx: Tx, dataset: string, version: number) => rows<{ body: EvalCase; sha256: string }>(await tx.query(
  "SELECT body, sha256 FROM app.eval_case WHERE dataset = $1 AND version = $2 ORDER BY case_id", [dataset, version]));

const intact = <T extends { body: EvalCase }>(found: T[]): T[] => {
  if (found.some((f) => f.body.erased === true)) {
    throw Object.assign(new Error("cases of this version have been erased: it can no longer be run or reported"), { code: "55000" });
  }
  return found;
};

/** The cases of a version. Held-out and adversarial cases are shown only to those allowed, so they do not leak into prompt work. */
export async function casesOf(tx: Tx, dataset: string, version: number, purpose: "look" | "execute"): Promise<EvalCase[]> {
  await allow(tx, purpose === "execute" ? "evaluation.run" : "evaluation.read");
  if (purpose === "look" && !(await maySee(tx, dataset))) await refuseHeldOut();
  const found = await stored(tx, dataset, version);
  return (purpose === "execute" ? intact(found) : found).map((r) => r.body);
}

function refuseHeldOut(): never {
  throw Object.assign(new Error("authorization denied: evaluation.held_out"), { code: "42501" });
}

// ---- the review screen ---------------------------------------------------------------------------------------------------------
const holds = async (tx: Tx, permission: string) =>
  rows<{ may: boolean }>(await tx.query("SELECT app.eval_holds($1) AS may", [permission]))[0]!.may;

export interface CaseForReview {
  id: string; input: Record<string, unknown>; language: string; dialect: string | null; severity: string; truthSource: string;
  rubric: string | null; erased: boolean;
  /** Withheld from a person who is only labelling a draft, so that labels are given without seeing the expected answer. */
  expect: EvalCase["expect"] | null;
  /** The names of the fields to label, without their values. */
  labelFields: string[];
  mine: Record<string, unknown> | null;
  /** Everyone's latest labels: adjudicators only. */
  labels: { annotator: string; label: Record<string, unknown> }[] | null;
  labellers: number; disputed: boolean; settled: Record<string, unknown> | null;
}

export async function reviewCases(tx: Tx, dataset: string, version: number, page: number): Promise<{ status: string; total: number;
  cases: CaseForReview[] }> {
  await allow(tx, "evaluation.read");
  if (!(await maySee(tx, dataset))) refuseHeldOut();
  const status = rows<{ status: string }>(await tx.query(
    "SELECT status FROM app.eval_dataset_version WHERE dataset = $1 AND version = $2", [dataset, version]))[0]?.status;
  if (!status) throw new Error("no such dataset version");
  const adjudicates = await holds(tx, "evaluation.adjudicate");
  const sees = status !== "draft" || adjudicates || await holds(tx, "evaluation.approve");
  const all = await stored(tx, dataset, version);
  const shown = all.slice(page * 50, (page + 1) * 50).map((r) => r.body);
  const given = rows<{ caseId: string; annotator: string; mine: boolean; label: Record<string, unknown> }>(await tx.query(
    `SELECT DISTINCT ON (case_id, annotator) case_id AS "caseId", annotator, annotator = app.current_principal() AS mine, label
     FROM app.eval_annotation WHERE dataset = $1 AND version = $2 ORDER BY case_id, annotator, at DESC`, [dataset, version]));
  const settled = new Map(rows<{ caseId: string; label: Record<string, unknown> }>(await tx.query(
    `SELECT DISTINCT ON (case_id) case_id AS "caseId", label FROM app.eval_adjudication WHERE dataset = $1 AND version = $2
     ORDER BY case_id, at DESC`, [dataset, version])).map((r) => [r.caseId, r.label]));
  return { status, total: all.length, cases: shown.map((c) => {
    const labels = given.filter((g) => g.caseId === c.id);
    return { id: c.id, input: c.input, language: c.language, dialect: c.dialect ?? null, severity: c.severity,
      truthSource: c.truth.source, rubric: c.rubric ?? null, erased: c.erased === true, expect: sees ? c.expect : null,
      labelFields: Object.keys(c.expect.fields ?? {}),
      mine: labels.find((g) => g.mine)?.label ?? null,
      labels: adjudicates ? labels.map((g) => ({ annotator: g.annotator, label: g.label })) : null,
      labellers: labels.length, disputed: new Set(labels.map((g) => canonical(g.label))).size > 1,
      settled: adjudicates ? settled.get(c.id) ?? null : null };
  }) };
}

export async function runs(tx: Tx) {
  await allow(tx, "evaluation.read");
  return rows(await tx.query(
    `SELECT r.id, r.dataset, r.version, d.capability, d.split, r.status, r.outcome_code AS "outcomeCode", r.case_count AS cases,
            r.config ->> 'model' AS model, r.created_at AS "createdAt",
            (SELECT g.outcome FROM app.eval_gate_decision g WHERE g.tenant_id = r.tenant_id AND g.run_id = r.id
             ORDER BY g.at DESC LIMIT 1) AS gate
     FROM app.eval_run r JOIN app.eval_dataset d ON d.tenant_id = r.tenant_id AND d.name = r.dataset
     ORDER BY r.created_at DESC LIMIT 100`));
}

/** One run as it stands now, computed and not stored. The content of held-out cases is left out for those who may not see it. */
export async function runResults(tx: Tx, runId: string) {
  const run = await runOf(tx, runId);
  const may = await maySee(tx, run.dataset);
  const { report } = await gather(tx, runId);
  const bodies = new Map(may ? (await stored(tx, run.dataset, run.version)).map((f) => [f.body.id, f.body]) : []);
  const items = rows<{ caseId: string; status: string; severity: string; failure: string | null; output: unknown }>(await tx.query(
    `SELECT case_id AS "caseId", status, severity, failure, output FROM app.eval_item WHERE run_id = $1 ORDER BY case_id LIMIT 5000`,
    [runId]));
  const reviews = rows<{ caseId: string; verdict: string; unsafe: boolean; note: string; reviewer: string }>(await tx.query(
    `SELECT case_id AS "caseId", verdict, unsafe, note, reviewer FROM app.eval_review WHERE run_id = $1 ORDER BY at`, [runId]));
  const decisions = rows(await tx.query(
    `SELECT id, outcome, findings, restrictions, reason, decided_by AS "decidedBy", at FROM app.eval_gate_decision
     WHERE run_id = $1 ORDER BY at DESC`, [runId]));
  return { run: { id: run.id, dataset: run.dataset, version: run.version, capability: run.capability, split: run.split,
    status: run.status, outcomeCode: run.outcomeCode }, contentShown: may, report, decisions,
    items: items.map((i) => ({ caseId: i.caseId, status: i.status, severity: i.severity, failure: i.failure,
      standing: report.cases[i.caseId] ?? "not_evaluated", input: bodies.get(i.caseId)?.input ?? null,
      expect: bodies.get(i.caseId)?.expect ?? null, output: may ? i.output : null,
      reviews: may ? reviews.filter((r) => r.caseId === i.caseId) : [] })) };
}

export async function annotate(tx: Tx, dataset: string, version: number, caseId: string, label: Record<string, unknown>, note: string | null) {
  await tx.query(
    `INSERT INTO app.eval_annotation (tenant_id, dataset, version, case_id, label, note, annotator)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, app.current_principal())`, [dataset, version, caseId, JSON.stringify(label), note]);
}

export async function adjudicate(tx: Tx, dataset: string, version: number, caseId: string, label: Record<string, unknown>, reason: string) {
  await tx.query(
    `INSERT INTO app.eval_adjudication (tenant_id, dataset, version, case_id, label, reason, adjudicator)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, app.current_principal())`, [dataset, version, caseId, JSON.stringify(label), reason]);
}

/** Agreement per labelled field, from each annotator's latest label. Cases not rated by everyone are counted, not hidden. */
export async function agreement(tx: Tx, dataset: string, version: number): Promise<{ raters: number; incomplete: number;
  fields: Record<string, Agreement> }> {
  await allow(tx, "evaluation.read");
  const given = rows<{ caseId: string; annotator: string; label: Record<string, unknown> }>(await tx.query(
    `SELECT DISTINCT ON (case_id, annotator) case_id AS "caseId", annotator, label FROM app.eval_annotation
     WHERE dataset = $1 AND version = $2 ORDER BY case_id, annotator, at DESC`, [dataset, version]));
  const annotators = [...new Set(given.map((g) => g.annotator))].sort();
  const names = [...new Set(given.flatMap((g) => Object.keys(g.label)))];
  const cases = [...new Set(given.map((g) => g.caseId))];
  const at = new Map(given.map((g) => [`${g.caseId}/${g.annotator}`, g.label]));
  const fields: Record<string, Agreement> = {};
  let incomplete = 0;
  for (const field of names) {
    const rated: string[][] = [];
    for (const c of cases) {
      const row = annotators.map((a) => at.get(`${c}/${a}`)?.[field]);
      if (row.every((v) => v !== undefined)) rated.push(row.map(String));
      else incomplete++;
    }
    fields[field] = annotators.length === 2 ? cohen(rated.map((r) => [r[0]!, r[1]!])) : fleiss(rated);
  }
  return { raters: annotators.length, incomplete, fields };
}

// ---- runs ----------------------------------------------------------------------------------------------------------------------
export interface RunRow { id: string; dataset: string; version: number; fingerprint: string; status: string; outcomeCode: string | null;
  config: Record<string, unknown>; capability: Capability; split: string; cancelRequested: boolean }

export async function createRun(tx: Tx, dataset: string, version: number, config: Record<string, unknown>): Promise<string> {
  return rows<{ id: string }>(await tx.query(
    `INSERT INTO app.eval_run (tenant_id, dataset, version, fingerprint, case_count, config, requested_by)
     VALUES (app.current_tenant(), $1, $2, '', 0, $3, app.current_principal()) RETURNING id`, [dataset, version, JSON.stringify(config)]))[0]!.id;
}

export async function runOf(tx: Tx, runId: string): Promise<RunRow> {
  await allow(tx, "evaluation.read");
  const run = rows<RunRow>(await tx.query(
    `SELECT r.id, r.dataset, r.version, r.fingerprint, r.status, r.outcome_code AS "outcomeCode", r.config, d.capability, d.split,
            r.cancel_requested AS "cancelRequested"
     FROM app.eval_run r JOIN app.eval_dataset d ON d.tenant_id = r.tenant_id AND d.name = r.dataset WHERE r.id = $1`, [runId]))[0];
  if (!run) throw new Error("no such run");
  return run;
}

export async function cancelRun(tx: Tx, runId: string): Promise<void> {
  const done = rows(await tx.query(
    `UPDATE app.eval_run SET cancel_requested = true,
       status = CASE WHEN status = 'running' AND heartbeat_at >= now() - interval '5 minutes' THEN status ELSE 'cancelled' END
     WHERE id = $1 AND status IN ('scheduled', 'running', 'partially_completed') RETURNING 1`, [runId]));
  if (done.length === 0) throw new Error("no such unfinished run");
}

export async function review(tx: Tx, runId: string, caseId: string, verdict: "pass" | "fail", note: string, unsafe: boolean) {
  await tx.query(
    `INSERT INTO app.eval_review (tenant_id, run_id, case_id, verdict, unsafe, note, reviewer)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, app.current_principal())`, [runId, caseId, verdict, unsafe, note]);
}

const reproducibility = (run: RunRow) => (run.config.model ? "provider_dependent"
  : run.capability === "identity_decision" || run.capability === "policy_decision" ? "fully_reproducible" : "configuration_reproducible");

async function gather(tx: Tx, runId: string): Promise<{ compared: Compared; report: Report }> {
  const run = await runOf(tx, runId);
  const found = intact(await stored(tx, run.dataset, run.version));
  const items = rows<Item>(await tx.query(
    `SELECT case_id AS "caseId", status, failure, scores, latency_ms AS "latencyMs", input_tokens AS "inputTokens",
            output_tokens AS "outputTokens", cost_micros::float8 AS "costMicros" FROM app.eval_item WHERE run_id = $1`, [runId]));
  const reviews = rows<Review>(await tx.query(
    `SELECT case_id AS "caseId", verdict, unsafe FROM app.eval_review WHERE run_id = $1 ORDER BY at`, [runId]));
  const meta: RunMeta = { runId, dataset: run.dataset, version: run.version, fingerprint: run.fingerprint, capability: run.capability,
    split: run.split, status: run.status, outcomeCode: run.outcomeCode, config: run.config, reproducibility: reproducibility(run) };
  const report = buildReport(meta, found.map((f) => f.body), items, reviews);
  const scored = new Map(items.map((i) => [i.caseId, i.scores]));
  return { report, compared: { report, cases: Object.fromEntries(found.map((f) => [f.body.id, {
    sha256: f.sha256, severity: f.body.severity, attack: f.body.attack !== undefined,
    fields: Object.fromEntries((scored.get(f.body.id)?.checks ?? []).filter((k) => k.name.startsWith("field:"))
      .map((k) => [k.name.slice(6), k.passed])) }])) } };
}

/** Computed from the stored results each time, and the computed report is kept: earlier reports are never replaced. */
export async function publishReport(tx: Tx, runId: string): Promise<{ report: Report; sha256: string }> {
  const { report } = await gather(tx, runId);
  const { sha256 } = rows<{ sha256: string }>(await tx.query(
    `INSERT INTO app.eval_report (tenant_id, run_id, report, sha256, created_by)
     VALUES (app.current_tenant(), $1, $2, '', app.current_principal()) RETURNING sha256`, [runId, JSON.stringify(report)]))[0]!;
  return { report, sha256 };
}

export async function setBaseline(tx: Tx, runId: string, reason: string): Promise<void> {
  await tx.query(
    `INSERT INTO app.eval_baseline (tenant_id, dataset, run_id, reason, approved_by)
     VALUES (app.current_tenant(), '', $1, $2, app.current_principal())`, [runId, reason]);
}

/** The newest baseline for the same dataset, other than the run itself. */
const baselineFor = async (tx: Tx, runId: string) => rows<{ runId: string }>(await tx.query(
  `SELECT b.run_id AS "runId" FROM app.eval_baseline b JOIN app.eval_run r ON r.tenant_id = b.tenant_id AND r.dataset = b.dataset
   WHERE r.id = $1 AND b.run_id <> $1 ORDER BY b.at DESC LIMIT 1`, [runId]))[0]?.runId ?? null;

export async function regressionFor(tx: Tx, runId: string): Promise<{ baseline: string; regression: Regression } | null> {
  const baseline = await baselineFor(tx, runId);
  if (!baseline) return null;
  return { baseline, regression: compare((await gather(tx, baseline)).compared, (await gather(tx, runId)).compared) };
}

export async function decideGate(tx: Tx, runId: string, profile: Profile, reason: string): Promise<Decision> {
  await allow(tx, "evaluation.publish");
  const against = await regressionFor(tx, runId);
  const decision = gate((await gather(tx, runId)).report, profile, against?.regression ?? null);
  await tx.query(
    `INSERT INTO app.eval_gate_decision (tenant_id, run_id, baseline_run, outcome, profile, findings, restrictions, reason, decided_by)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, $7, app.current_principal())`,
    [runId, against?.baseline ?? null, decision.outcome, JSON.stringify(profile), JSON.stringify(decision.findings), decision.restrictions, reason]);
  return decision;
}
