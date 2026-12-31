// Phase 15: the governed policy lifecycle, decisions, and what can be asked about them. The database checks every write again.
// Nothing here sends, pays, changes or approves anything outside these tables.
import { createHash, randomUUID } from "node:crypto";
import { canonical, documentProblems, isInstant, type Authority, type Context, type PolicyDocument } from "../domain/document.ts";
import { ENGINE_VERSION, evaluate, InvalidFact, runPolicyTests, type Fact, type Result, type Version } from "../domain/evaluate.ts";
import type { Tx } from "./store.ts";

const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;
const allow = (tx: Tx, permission: string) => tx.query("SELECT app.require($1)", [permission]);
const holds = async (tx: Tx, permission: string) =>
  rows<{ d: string }>(await tx.query("SELECT app.decide($1) AS d", [permission]))[0]?.d === "ALLOW";
const fail = (code: string, message: string) => Object.assign(new Error(message), { code });
const sha = (text: string) => createHash("sha256").update(text).digest("hex");
const iso = (column: string) => `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
const now = async (tx: Tx) => rows<{ at: string }>(await tx.query(`SELECT ${iso("date_trunc('milliseconds', now())")} AS at`))[0]!.at;

/** How a run of the engine is described in evidence. Calendar days depend on the zone database of the process. */
const environment = () => ({ node: process.versions.node, tzdata: process.versions.tz ?? "unknown" });

// ---- the lifecycle -------------------------------------------------------------------------------------------------------------
function draftable(document: unknown): PolicyDocument {
  const d = document as Partial<PolicyDocument> | null;
  if (!d || typeof d.key !== "string" || typeof d.decisionType !== "string" || typeof d.layer !== "string") {
    throw fail("23514", "a draft needs at least a key, a decision type and a layer");
  }
  return d as PolicyDocument;
}

export async function createDraft(tx: Tx, document: unknown): Promise<{ key: string; version: number }> {
  const d = draftable(document);
  return rows<{ key: string; version: number }>(await tx.query(
    `INSERT INTO app.decision_policy_version (tenant_id, policy_key, version, decision_type, layer, document, sha256, created_by, edited_by)
     VALUES (app.current_tenant(), $1, 0, $2, $3, $4, '', app.current_principal(), app.current_principal())
     RETURNING policy_key AS key, version`, [d.key, d.decisionType, d.layer, JSON.stringify(d)]))[0]!;
}

async function versionOf(tx: Tx, key: string, version: number) {
  const found = rows<{ state: string; sha256: string; document: PolicyDocument }>(await tx.query(
    "SELECT state, sha256, document FROM app.decision_policy_version WHERE policy_key = $1 AND version = $2", [key, version]))[0];
  if (!found) throw new Error("no such policy version");
  return found;
}

export async function editDraft(tx: Tx, key: string, version: number, document: unknown): Promise<void> {
  await versionOf(tx, key, version);
  await tx.query("UPDATE app.decision_policy_version SET document = $3 WHERE policy_key = $1 AND version = $2",
    [key, version, JSON.stringify(draftable(document))]);
}

type State = "draft" | "validated" | "review_pending" | "approved" | "published" | "suspended" | "retired";
async function move(tx: Tx, key: string, version: number, state: State, reason: string | null, from: string | null = null, to: string | null = null) {
  await versionOf(tx, key, version);
  await tx.query(
    `UPDATE app.decision_policy_version SET state = $3, reason = $4, effective_from = coalesce($5::timestamptz, effective_from),
       effective_to = coalesce($6::timestamptz, effective_to) WHERE policy_key = $1 AND version = $2`,
    [key, version, state, reason, from, to]);
}

/** Moves a draft on only when nothing is wrong with it. */
export async function validatePolicy(tx: Tx, key: string, version: number): Promise<{ problems: string[] }> {
  await allow(tx, "decision_policy.author");
  const v = await versionOf(tx, key, version);
  const problems = documentProblems(v.document, "tenant");
  if (problems.length === 0 && v.state === "draft") await move(tx, key, version, "validated", null);
  return { problems };
}

export async function testPolicy(tx: Tx, key: string, version: number) {
  const v = await versionOf(tx, key, version);
  const problems = documentProblems(v.document, "tenant");
  if (problems.length > 0) throw fail("55000", `the policy is not valid: ${problems[0]}`);
  const run = runPolicyTests({ owner: "tenant", key, version, sha256: v.sha256, document: v.document });
  await tx.query(
    `INSERT INTO app.decision_policy_test_run (tenant_id, policy_key, version, sha256, engine_version, passed, report, run_by)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, app.current_principal())`,
    [key, version, v.sha256, run.engineVersion, run.passed, JSON.stringify(run)]);
  return run;
}

export const submitPolicy = (tx: Tx, key: string, version: number) => move(tx, key, version, "review_pending", null);
export const returnPolicy = (tx: Tx, key: string, version: number, reason: string) => move(tx, key, version, "draft", reason);
export async function approvePolicy(tx: Tx, key: string, version: number, reason: string): Promise<void> {
  const tested = rows(await tx.query(
    `SELECT 1 FROM app.decision_policy_test_run t JOIN app.decision_policy_version v
       ON v.tenant_id = t.tenant_id AND v.policy_key = t.policy_key AND v.version = t.version AND v.sha256 = t.sha256
     WHERE t.policy_key = $1 AND t.version = $2 AND t.passed AND t.engine_version = $3`, [key, version, ENGINE_VERSION]));
  if (tested.length === 0) throw fail("55000", "run its test cases with the current engine first; they must pass");
  await move(tx, key, version, "approved", reason);
}
export async function publishPolicy(tx: Tx, key: string, version: number, reason: string, from: string | null, to: string | null) {
  for (const at of [from, to]) if (at !== null && !isInstant(at)) throw fail("23514", "times are UTC instants such as 2027-01-31T00:00:00Z");
  await move(tx, key, version, "published", reason, from, to);
}
export const suspendPolicy = (tx: Tx, key: string, version: number, reason: string) => move(tx, key, version, "suspended", reason);
export const resumePolicy = (tx: Tx, key: string, version: number, reason: string) => move(tx, key, version, "published", reason);
export const retirePolicy = (tx: Tx, key: string, version: number, reason: string) => move(tx, key, version, "retired", reason);

export async function policies(tx: Tx) {
  await allow(tx, "decision_policy.read");
  return rows(await tx.query(
    `SELECT policy_key AS key, version, state, decision_type AS "decisionType", layer, document ->> 'name' AS name,
            effective_from AS "effectiveFrom", effective_to AS "effectiveTo"
     FROM app.decision_policy_version ORDER BY policy_key, version DESC LIMIT 500`));
}

export async function policyDetail(tx: Tx, key: string, version: number) {
  await allow(tx, "decision_policy.read");
  const found = rows(await tx.query(
    `SELECT policy_key AS key, version, state, document, sha256, effective_from AS "effectiveFrom", effective_to AS "effectiveTo",
            created_by AS "createdBy", approved_by AS "approvedBy", published_by AS "publishedBy", reason
     FROM app.decision_policy_version WHERE policy_key = $1 AND version = $2`, [key, version]))[0];
  if (!found) throw new Error("no such policy version");
  const history = rows(await tx.query(
    `SELECT from_state AS "from", to_state AS "to", actor, reason, at FROM app.decision_policy_event
     WHERE policy_key = $1 AND version = $2 ORDER BY at`, [key, version]));
  const testRuns = rows(await tx.query(
    `SELECT passed, engine_version AS "engineVersion", sha256, report, at FROM app.decision_policy_test_run
     WHERE policy_key = $1 AND version = $2 ORDER BY at DESC LIMIT 5`, [key, version]));
  return { ...found, history, testRuns };
}

// ---- which versions govern an instant ------------------------------------------------------------------------------------------
interface Stored { owner: "platform" | "tenant"; key: string; version: number; sha256: string; document: PolicyDocument; suspended: boolean }

async function inForce(tx: Tx, decisionType: string, at: string): Promise<Stored[]> {
  const where = `decision_type = $1 AND state IN ('published', 'suspended') AND effective_from <= $2::timestamptz
    AND (effective_to IS NULL OR effective_to > $2::timestamptz)`;
  return rows<Stored>(await tx.query(
    `SELECT 'platform' AS owner, policy_key AS key, version, sha256, document, state = 'suspended' AS suspended
     FROM ai.platform_policy_version WHERE ${where}
     UNION ALL
     SELECT 'tenant', policy_key, version, sha256, document, state = 'suspended' FROM app.decision_policy_version WHERE ${where}`,
    [decisionType, at]));
}

// ---- decisions -----------------------------------------------------------------------------------------------------------------
export interface DecisionRequest {
  idempotencyKey: string; decisionType: string; subject: { type: string; id: string }; context: Context;
  /** What the caller states. Its authority is limited below. */
  facts: Fact[];
  receiptId?: string; correlationId?: string; causationId?: string;
}

const NAME = /^[a-z][a-z0-9_.-]{2,79}$/;
/** A caller may state an assertion or a model's extraction, and with leave that a person checked it. Records and other
 * systems are only ever added by the server, which read them itself. */
const CALLER_AUTHORITIES: readonly Authority[] = ["customer_assertion", "ai_extracted", "human_verified"];

async function callerFacts(tx: Tx, facts: unknown): Promise<Fact[]> {
  if (!Array.isArray(facts) || facts.length > 100) throw fail("23514", "facts is a list of up to 100");
  const at = await now(tx);
  const principal = rows<{ who: string }>(await tx.query("SELECT app.current_principal()::text AS who"))[0]!.who;
  const stated = (facts as Partial<Fact>[]).map((f) => {
    if (typeof f?.name !== "string" || f.value === undefined || !CALLER_AUTHORITIES.includes(f.authority as Authority)) {
      throw fail("23514", "a stated fact needs a name, a value and an authority the caller may claim");
    }
    return {
      name: f.name, value: f.value, authority: f.authority as Authority, observedAt: f.observedAt ?? at,
      // who vouches is the signed-in person, whatever the request said
      source: `caller:${principal}`, ...(typeof f.sourceRef === "string" ? { sourceRef: f.sourceRef.slice(0, 200) } : {}),
      ...(typeof f.expiresAt === "string" ? { expiresAt: f.expiresAt } : {}),
    } satisfies Fact;
  });
  if (stated.some((f) => f.authority === "human_verified")) await allow(tx, "decision.attest");
  return stated;
}

export interface Decision extends Omit<Result, "policies"> {
  id: string; evaluatedAt: string; replayed: boolean;
  policies: { owner: string; key: string; version: number; outcome: string }[];
}

/** `serverFacts` are those the host read from records itself; they are never taken from a request. */
export async function decide(tx: Tx, request: DecisionRequest, serverFacts: readonly Fact[] = []): Promise<Decision> {
  await allow(tx, "decision.evaluate");
  if (!NAME.test(request.decisionType)) throw fail("23514", "that is not a decision type");
  const stated = await callerFacts(tx, request.facts);
  const fingerprint = sha(canonical({ decisionType: request.decisionType, subject: request.subject, context: request.context,
    receiptId: request.receiptId ?? null,
    facts: stated.map((f) => ({ name: f.name, value: f.value, authority: f.authority })) }));

  // One request at a time per key; policy changes wait for decisions in progress and the other way round.
  await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('decision_key:' || app.current_tenant()::text || ':' || $1, 0))",
    [request.idempotencyKey]);
  const earlier = rows<{ fingerprint: string; record: Decision }>(await tx.query(
    `SELECT fingerprint, jsonb_build_object('id', id, 'outcome', outcome, 'reasons', reason_codes, 'conditions', conditions,
       'missing', trace -> 'missing', 'conflicts', trace -> 'conflicts', 'engineVersion', engine_version,
       'evaluatedAt', ${iso("evaluated_at")}, 'authorizes', false, 'policies', trace -> 'summary') AS record
     FROM app.decision_record WHERE idempotency_key = $1`, [request.idempotencyKey]))[0];
  if (earlier) {
    if (earlier.fingerprint !== fingerprint) throw fail("55000", "that idempotency key was used for a different request");
    return { ...earlier.record, replayed: true };
  }

  await tx.query(`SELECT pg_advisory_xact_lock_shared(hashtextextended('decision_policy:' || app.current_tenant()::text, 0)),
                         pg_advisory_xact_lock_shared(hashtextextended('decision_policy:platform', 0))`);
  const at = await now(tx);
  const versions = await inForce(tx, request.decisionType, at);
  const all = [...serverFacts, ...stated];
  let result: Result;
  const started = performance.now();
  try {
    result = evaluate(versions, all, request.context, at);
  } catch (error) {
    if (error instanceof InvalidFact) throw fail("23514", error.message);
    throw error;
  }
  const durationMs = Math.round(performance.now() - started);
  // Only what some policy asked for is kept.
  const declared = new Set(versions.flatMap((v) => Object.keys(v.document.inputs ?? {})));
  const summary = result.policies.map((p) => ({ owner: p.owner, key: p.key, version: p.version, outcome: p.outcome }));
  const named = versions.map((v) => ({ owner: v.owner, key: v.key, version: v.version, sha256: v.sha256, suspended: v.suspended }))
    .sort((a, b) => canonical(a).localeCompare(canonical(b)));
  const saved = rows<{ id: string; evaluatedAt: string }>(await tx.query(
    `INSERT INTO app.decision_record (tenant_id, idempotency_key, fingerprint, decision_type, subject_type, subject_id, receipt_id,
       outcome, reason_codes, conditions, policies, context, facts, facts_sha256, trace, engine_version, environment,
       requested_by, correlation_id, causation_id, evaluated_at, record_sha256, duration_ms)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, '', $13, $14, $15,
       app.current_principal(), $16, $17, now(), '', $18)
     RETURNING id, ${iso("evaluated_at")} AS "evaluatedAt"`,
    [request.idempotencyKey, fingerprint, request.decisionType, request.subject.type, request.subject.id, request.receiptId ?? null,
      result.outcome, result.reasons, result.conditions, JSON.stringify(named), JSON.stringify(request.context),
      JSON.stringify(all.filter((f) => declared.has(f.name))),
      JSON.stringify({ policies: result.policies, summary, missing: result.missing, conflicts: result.conflicts }),
      result.engineVersion, JSON.stringify(environment()), request.correlationId ?? randomUUID(), request.causationId ?? null, durationMs]))[0]!;
  const { policies: _, ...rest } = result;
  return { ...rest, id: saved.id, evaluatedAt: saved.evaluatedAt, policies: summary, replayed: false };
}

export async function decisions(tx: Tx, decisionType: string | null) {
  await allow(tx, "decision.read");
  return rows(await tx.query(
    `SELECT id, decision_type AS "decisionType", subject_type AS "subjectType", subject_id AS "subjectId", outcome,
            reason_codes AS reasons, ${iso("evaluated_at")} AS "evaluatedAt"
     FROM app.decision_record WHERE $1::text IS NULL OR decision_type = $1 ORDER BY evaluated_at DESC LIMIT 100`, [decisionType]));
}

interface Record_ {
  id: string; decisionType: string; subjectType: string; subjectId: string; outcome: string; reasons: string[]; conditions: string[];
  policies: { owner: "platform" | "tenant"; key: string; version: number; sha256: string; suspended: boolean }[];
  context: Context; facts: Fact[]; trace: Record<string, unknown>; engineVersion: string; environment: Record<string, string>;
  requestedBy: string; correlationId: string; evaluatedAt: string; mine: boolean; intact: boolean; factsErased: boolean;
}

async function load(tx: Tx, id: string): Promise<Record_> {
  const found = rows<Record_>(await tx.query(
    `SELECT r.id, r.decision_type AS "decisionType", r.subject_type AS "subjectType", r.subject_id AS "subjectId", r.outcome,
            r.reason_codes AS reasons, r.conditions, r.policies, r.context, r.facts, r.trace, r.engine_version AS "engineVersion",
            r.environment, r.requested_by AS "requestedBy", r.correlation_id AS "correlationId", ${iso("r.evaluated_at")} AS "evaluatedAt",
            r.requested_by = app.current_principal() AS mine,
            app.decision_digest(r) = r.record_sha256 AND (r.facts = '[]'::jsonb
              OR r.facts_sha256 = encode(sha256(convert_to(r.facts::text, 'UTF8')), 'hex')) AS intact,
            r.facts = '[]'::jsonb AND r.facts_sha256 <> encode(sha256(convert_to('[]', 'UTF8')), 'hex') AS "factsErased"
     FROM app.decision_record r WHERE r.id = $1`, [id]))[0];
  if (!found) throw new Error("no such decision");
  return found;
}

/** The whole record for those who may read decisions; to the person who asked, the outcome and what is missing. */
export async function decisionRecord(tx: Tx, id: string) {
  const full = await holds(tx, "decision.read");
  if (!full) await allow(tx, "decision.evaluate");
  const r = await load(tx, id);
  if (full) { const { mine: _, ...record } = r; return record; }
  if (!r.mine) throw fail("42501", "authorization denied: decision.read");
  return { id: r.id, decisionType: r.decisionType, outcome: r.outcome, reasons: r.reasons, conditions: r.conditions,
    missing: r.trace.missing, policies: r.policies.map((p) => ({ key: p.key, version: p.version })), evaluatedAt: r.evaluatedAt };
}

// ---- asking "what if": no decision is made; only that it was asked is counted --------------------------------------------------
const asked = (tx: Tx, kind: "simulate" | "impact" | "replay") => tx.query(
  "INSERT INTO app.decision_simulation (tenant_id, kind, actor) VALUES (app.current_tenant(), $1, app.current_principal())", [kind]);

async function exact(tx: Tx, named: Record_["policies"]): Promise<Version[]> {
  const versions: Version[] = [];
  for (const p of named) { // one query at a time: they share a connection
    const found = rows<{ document: PolicyDocument; sha256: string }>(await tx.query(
      p.owner === "platform"
        ? "SELECT document, sha256 FROM ai.platform_policy_version WHERE policy_key = $1 AND version = $2"
        : "SELECT document, sha256 FROM app.decision_policy_version WHERE policy_key = $1 AND version = $2", [p.key, p.version]))[0];
    if (!found || found.sha256 !== p.sha256) throw fail("55000", "a policy version this decision used is not available as it was");
    versions.push({ ...p, document: found.document });
  }
  return versions;
}

/** The same versions again (does the record still follow from them), and today's versions on the same facts (a reassessment). */
export async function replayDecision(tx: Tx, id: string) {
  await allow(tx, "decision.read");
  await asked(tx, "replay");
  const r = await load(tx, id);
  if (r.factsErased) throw fail("55000", "the facts of this decision have been erased: it cannot be replayed");
  const original = evaluate(await exact(tx, r.policies), r.facts, r.context, r.evaluatedAt);
  const at = await now(tx);
  const current = evaluate(await inForce(tx, r.decisionType, at), r.facts, r.context, at);
  return { simulated: true, recorded: { outcome: r.outcome, reasons: r.reasons, engineVersion: r.engineVersion, environment: r.environment },
    original: { outcome: original.outcome, reasons: original.reasons, reproduces: original.outcome === r.outcome
      && canonical(original.reasons) === canonical(r.reasons), engineVersion: ENGINE_VERSION, environment: environment() },
    reassessment: { at, outcome: current.outcome, reasons: current.reasons, missing: current.missing } };
}

const replacing = (set: readonly Version[], candidate: Version) =>
  [...set.filter((v) => !(v.owner === candidate.owner && v.key === candidate.key)), candidate];

export interface Scenario { facts: Fact[]; context: Context; at?: string }

/** A stored version of any state, or a document not yet stored, alone and in place of its key among those in force. */
export async function simulate(tx: Tx, target: { key: string; version: number } | { document: unknown }, scenario: Scenario) {
  await allow(tx, "decision_policy.read");
  await asked(tx, "simulate");
  const stored = "key" in target ? await versionOf(tx, target.key, target.version) : null;
  const document = stored ? stored.document : draftable((target as { document: unknown }).document);
  const problems = documentProblems(document, "tenant");
  if (problems.length > 0) return { simulated: true, problems };
  const candidate: Version = { owner: "tenant", key: document.key, version: "key" in target ? target.version : 0,
    sha256: stored?.sha256 ?? "unsaved", document };
  const at = scenario.at ?? await now(tx);
  if (!Array.isArray(scenario.facts) || scenario.facts.length > 100) throw fail("23514", "facts is a list of up to 100");
  const facts = scenario.facts.map((f) => ({ ...f, source: "simulation", observedAt: f.observedAt ?? at }));
  try {
    const set = await inForce(tx, document.decisionType, at);
    return { simulated: true, problems, at, alone: evaluate([candidate], facts, scenario.context, at),
      inForce: evaluate(set, facts, scenario.context, at), withCandidate: evaluate(replacing(set, candidate), facts, scenario.context, at) };
  } catch (error) {
    if (error instanceof InvalidFact) throw fail("23514", error.message);
    throw error;
  }
}

/** What recent decisions would have been had this version been in force. An estimate from the facts that were collected. */
export async function impact(tx: Tx, key: string, version: number, limit = 100) {
  await allow(tx, "decision_policy.read");
  await allow(tx, "decision.read");
  await asked(tx, "impact");
  const v = await versionOf(tx, key, version);
  if (documentProblems(v.document, "tenant").length > 0) throw fail("55000", "the policy is not valid");
  const candidate: Version = { owner: "tenant", key, version, sha256: v.sha256, document: v.document };
  const recent = rows<{ id: string; facts: Fact[]; context: Context; at: string; outcome: string }>(await tx.query(
    `SELECT id, facts, context, ${iso("evaluated_at")} AS at, outcome FROM app.decision_record
     WHERE decision_type = $1 AND facts <> '[]'::jsonb ORDER BY evaluated_at DESC LIMIT $2`,
    [v.document.decisionType, Math.min(Math.max(limit, 1), 200)]));
  const set = await inForce(tx, v.document.decisionType, await now(tx));
  const changes = new Map<string, { count: number; examples: string[] }>();
  let changed = 0;
  for (const r of recent) {
    const before = evaluate(set, r.facts, r.context, r.at).outcome;
    const after = evaluate(replacing(set, candidate), r.facts, r.context, r.at).outcome;
    if (before === after) continue;
    changed++;
    const entry = changes.get(`${before} -> ${after}`) ?? { count: 0, examples: [] };
    entry.count++;
    if (entry.examples.length < 5) entry.examples.push(r.id);
    changes.set(`${before} -> ${after}`, entry);
  }
  return { simulated: true, decisionType: v.document.decisionType, examined: recent.length, changed,
    changes: Object.fromEntries([...changes].sort(([a], [b]) => a.localeCompare(b))),
    scope: { jurisdictions: v.document.jurisdictions ?? "all", channels: v.document.channels ?? "all",
      customerClasses: v.document.customerClasses ?? "all", products: v.document.products ?? "all" },
    limits: ["only the newest decisions with facts still held are examined, not all of them",
      "facts the current policies never asked for are absent, so new inputs show as missing",
      "platform and other workspaces are not assessed"] };
}

/** How often each rule of a version has matched in recorded decisions. */
export async function coverage(tx: Tx, key: string, version: number) {
  await allow(tx, "decision_policy.read");
  const v = await versionOf(tx, key, version);
  const counted = rows<{ rule: string; n: number }>(await tx.query(
    `SELECT m.rule, count(*)::int AS n FROM app.decision_record r
       CROSS JOIN LATERAL jsonb_array_elements(r.trace -> 'policies') p
       CROSS JOIN LATERAL jsonb_array_elements_text(p -> 'matched') m(rule)
     WHERE p ->> 'owner' = 'tenant' AND p ->> 'key' = $1 AND (p ->> 'version')::int = $2 GROUP BY m.rule`, [key, version]));
  const hits = new Map(counted.map((c) => [c.rule, c.n]));
  return (v.document.rules ?? []).map((r) => ({ rule: r.id, matched: hits.get(r.id) ?? 0 }));
}

/** For the maintenance role: figures for the last hour across workspaces. Counts and times only. */
export async function decisionStats(maintenance: { query(text: string): Promise<unknown> }) {
  const hour = "now() - interval '1 hour'";
  return rows<{ metric: "outcome" | "missing" | "ms_p95" | "ms_max" | "change" | "simulation"; label: string; n: number }>(
    await maintenance.query(
      `SELECT 'outcome' AS metric, outcome AS label, count(*)::int AS n FROM app.decision_record WHERE evaluated_at > ${hour} GROUP BY outcome
       UNION ALL SELECT 'missing', '', count(*)::int FROM app.decision_record WHERE evaluated_at > ${hour} AND missing_facts > 0
       UNION ALL SELECT 'ms_p95', '', coalesce(percentile_disc(0.95) WITHIN GROUP (ORDER BY duration_ms), 0)::int
         FROM app.decision_record WHERE evaluated_at > ${hour}
       UNION ALL SELECT 'ms_max', '', coalesce(max(duration_ms), 0)::int FROM app.decision_record WHERE evaluated_at > ${hour}
       UNION ALL SELECT 'change', to_state, count(*)::int FROM app.decision_policy_event
         WHERE at > ${hour} AND to_state IN ('published', 'suspended', 'retired') GROUP BY to_state
       UNION ALL SELECT 'change', 'platform_' || state, count(*)::int FROM ai.platform_policy_version
         WHERE updated_at > ${hour} AND state IN ('published', 'suspended', 'retired') GROUP BY state
       UNION ALL SELECT 'simulation', kind, count(*)::int FROM app.decision_simulation WHERE at > ${hour} GROUP BY kind`));
}
