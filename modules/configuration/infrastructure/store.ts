// Configurations, their versions and where they are in force. The database checks every write again; these statements only
// ask. What a publication changes elsewhere is done by the subsystem that owns it, through the Host, in this transaction.
import { semanticDiff } from "../domain/diff.ts";
import { compilePolicy, compileSla, compileVoice, compileVoiceAgent, type SlaTarget } from "../domain/kinds.ts";
import { SCHEMA_VERSION, VALIDATOR_VERSION, finding, type Catalog, type Finding } from "../domain/schema.ts";
import { TEMPLATES } from "../domain/templates.ts";
import { COMPILER_VERSION, compileWorkflow, runTests, simulate, type Compiled, type Machine, type Step, type Workflow } from "../domain/workflow.ts";

export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
export type Kind = "workflow" | "sla_targets" | "policy_parameters" | "voice_policy" | "voice_agent";
export type Environment = "testing" | "staging" | "production";

/** The other subsystems, each through its own public interface. The console composes it; tests may substitute it. */
export interface Host {
  catalog(tx: Tx): Promise<Catalog>;                                   // Phases 15, 18 and 8
  machine: Machine;                                                     // Phase 17's state machine
  policyProblems(document: unknown): string[];                          // Phase 15's validator
  defineWorkflow(tx: Tx, name: string, steps: Step[], reason: string): Promise<{ version: number }>; // Phase 17
  retireWorkflow(tx: Tx, name: string): Promise<number>;                // Phase 17
  saveSla(tx: Tx, target: SlaTarget): Promise<void>;                    // Phase 20
  createPolicyDraft(tx: Tx, document: unknown): Promise<{ key: string; version: number }>; // Phase 15
  consumeGrant(tx: Tx, grantId: string, approval: Approval): Promise<string>; // Phase 16; "consumed" when it held
}

/** What Phase 16 is asked to approve. The same values bind the decision, the grant and its use. */
export interface Approval {
  operation: "configuration.publish" | "configuration.publish_critical"; resourceType: "configuration"; resourceId: string;
  parameters: { sha256: string; environment: "production" }; audience: "configuration.publish";
}
const approvalFor = (v: { id: string; sha256: string; risk: number }): Approval => ({
  operation: v.risk >= 4 ? "configuration.publish_critical" : "configuration.publish", resourceType: "configuration", resourceId: v.id,
  parameters: { sha256: v.sha256, environment: "production" }, audience: "configuration.publish" });

const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;
const refuse = (message: string) => Object.assign(new Error(message), { code: "55000" });
const demand = async (tx: Tx, permission: string) => { await tx.query("SELECT app.require($1)", [permission]); };

interface Version {
  id: string; configId: string; kind: Kind; name: string; version: number; state: "draft" | "submitted" | "withdrawn";
  content: unknown; sha256: string; revision: number; risk: number | null; compiled: Record<string, unknown> | null; note: string;
  template: string | null; basedOn: number | null;
}
const VERSION = `SELECT v.id, v.config_id AS "configId", d.kind, d.name, v.version, v.state, v.content, v.sha256, v.revision,
  -- as the deployment guard will weigh it, so that the approval asked for is the one publication will demand
  CASE WHEN v.risk IS NOT NULL THEN greatest(v.risk, app.config_risk(v.tenant_id, v.config_id, v.compiled)) END AS risk,
  v.compiled, v.note, v.template, v.based_on AS "basedOn", v.created_by AS "createdBy", v.submitted_by AS "submittedBy",
  v.compiler_version AS "compilerVersion"
  FROM app.config_version v JOIN app.config_definition d ON d.tenant_id = v.tenant_id AND d.id = v.config_id`;

export async function versionOf(tx: Tx, configId: string, version: number): Promise<Version> {
  await demand(tx, "config.read");
  const found = rows<Version>(await tx.query(`${VERSION} WHERE v.config_id = $1 AND v.version = $2`, [configId, version]))[0];
  if (!found) throw new Error("no such configuration version");
  return found;
}

/** The newest row of each environment is what is in force there; a suspension leaves nothing. */
const ACTIVE = `SELECT DISTINCT ON (config_id, environment) config_id, environment, CASE WHEN action = 'suspend' THEN NULL ELSE version END AS version
  FROM app.config_deployment ORDER BY config_id, environment, seq DESC`;

export async function list(tx: Tx) {
  await demand(tx, "config.read");
  return {
    configurations: rows(await tx.query(
      `WITH active AS (${ACTIVE})
       SELECT d.id, d.kind, d.name, d.title,
         (SELECT max(v.version) FROM app.config_version v WHERE v.config_id = d.id) AS latest,
         (SELECT v.version FROM app.config_version v WHERE v.config_id = d.id AND v.state = 'draft') AS draft,
         coalesce((SELECT jsonb_object_agg(a.environment, a.version) FROM active a WHERE a.config_id = d.id AND a.version IS NOT NULL), '{}') AS active
       FROM app.config_definition d ORDER BY d.kind, d.name LIMIT 500`)),
    templates: TEMPLATES.map(({ id, version, kind, title }) => ({ id, version, kind, title })),
  };
}

export async function detail(tx: Tx, configId: string) {
  await demand(tx, "config.read");
  const definition = rows(await tx.query("SELECT id, kind, name, title FROM app.config_definition WHERE id = $1", [configId]))[0];
  if (!definition) throw new Error("no such configuration");
  const versions = rows<Version & { createdBy: string }>(await tx.query(`${VERSION} WHERE v.config_id = $1 ORDER BY v.version DESC`, [configId]));
  const deployments = rows<{ environment: Environment; action: string; version: number }>(await tx.query(
    `SELECT environment, action, version, actor, reason, at, grant_id AS "grantId" FROM app.config_deployment
     WHERE config_id = $1 ORDER BY seq DESC LIMIT 100`, [configId]));
  const active: Partial<Record<Environment, number>> = {};
  const seen = new Set<string>();
  for (const d of deployments) {
    if (seen.has(d.environment)) continue;
    seen.add(d.environment);
    if (d.action !== "suspend") active[d.environment] = d.version;
  }
  return {
    ...definition, active, deployments,
    versions: versions.map(({ content: _content, compiled: _compiled, ...v }) => ({
      ...v, approval: v.state === "submitted" ? approvalFor(v as { id: string; sha256: string; risk: number }) : null })),
  };
}

async function insertDraft(tx: Tx, configId: string, content: unknown, note: string, template: string | null, basedOn: number | null) {
  return rows<{ version: number; revision: number }>(await tx.query(
    `INSERT INTO app.config_version (tenant_id, config_id, version, schema_version, content, sha256, template, based_on, note,
       created_by, edited_by)
     VALUES (app.current_tenant(), $1, 0, $2, $3, '', $4, $5, $6, app.current_principal(), '{}') RETURNING version, revision`,
    [configId, SCHEMA_VERSION, JSON.stringify(content), template, basedOn, note]))[0]!;
}

const EMPTY: Readonly<Record<Kind, unknown>> = {
  workflow: { start: "done", nodes: [{ id: "done", type: "end", x: 280, y: 60, config: {} }], edges: [], tests: [] },
  sla_targets: { targets: [] },
  policy_parameters: { template: "return_window", parameters: { windowDays: 30 } },
  // both directions off: publishing an untouched draft allows nothing
  voice_policy: { inbound: false, outbound: false, timeZone: "Africa/Lagos", callingHours: { from: 9, to: 18 },
    defaultLanguage: "en", fallbackLanguages: ["en"], retentionDays: 90 },
  voice_agent: { purpose: "Describe what this agent is for.", instructions: "Listen, ask what is needed, and hand over to a person.",
    languages: ["en"], capabilities: [{ name: "gather_information" }, { name: "request_escalation" }], escalateWhen: ["customer_asks"],
    knowledge: [], speech: { speechToText: "openai-stt", textToSpeech: "openai-tts" },
    model: { provider: "openai", model: "not-chosen" }, scenarios: [] },
};

export async function create(tx: Tx, input: { kind: Kind; name: string; title: string; note: string; template?: string; content?: unknown }) {
  const template = input.template === undefined ? null : TEMPLATES.find((t) => t.id === input.template && t.kind === input.kind);
  if (template === undefined) throw new Error("no such template for that kind");
  const { id } = rows<{ id: string }>(await tx.query(
    `INSERT INTO app.config_definition (tenant_id, kind, name, title, created_by)
     VALUES (app.current_tenant(), $1, $2, $3, app.current_principal()) RETURNING id`, [input.kind, input.name, input.title]))[0]!;
  // An imported document is content like any other: untrusted, and checked when it is validated and submitted.
  const content = input.content ?? template?.content ?? EMPTY[input.kind];
  return { id, ...(await insertDraft(tx, id, content, input.note, template ? `${template.id}@${template.version}` : null, null)) };
}

export async function newDraft(tx: Tx, configId: string, from: number, note: string) {
  const source = await versionOf(tx, configId, from);
  return insertDraft(tx, configId, source.content, note, source.template, from);
}

export async function saveDraft(tx: Tx, configId: string, version: number, revision: number, content: unknown, note: string) {
  const done = rows<{ revision: number; sha256: string }>(await tx.query(
    `UPDATE app.config_version SET content = $4, note = $5, revision = revision + 1
     WHERE config_id = $1 AND version = $2 AND revision = $3 AND state = 'draft' RETURNING revision, sha256`,
    [configId, version, revision, JSON.stringify(content), note]));
  if (done.length === 0) {
    await versionOf(tx, configId, version); // says "no such" when that is the reason
    throw refuse("someone else changed this draft since you opened it; open it again");
  }
  return done[0]!;
}

export async function withdraw(tx: Tx, configId: string, version: number) {
  const v = await versionOf(tx, configId, version);
  await tx.query("UPDATE app.config_version SET state = 'withdrawn', revision = revision + 1 WHERE id = $1", [v.id]);
  return { version };
}

export interface Checked { findings: Finding[]; errors: number; compiled: Record<string, unknown> | null; validator: string; compiler: string }

/** Every level of validation for one document, against what exists now. */
export async function check(tx: Tx, host: Host, kind: Kind, name: string, content: unknown): Promise<Checked> {
  let findings: Finding[], compiled: Record<string, unknown> | null;
  if (kind === "workflow") {
    const built = compileWorkflow(content, await host.catalog(tx));
    findings = built.findings;
    compiled = built.compiled as Record<string, unknown> | null;
    if (built.compiled) findings = [...findings, ...runTests(content as Workflow, built.compiled, host.machine)];
  } else if (kind === "sla_targets") {
    ({ findings, compiled } = compileSla(content) as { findings: Finding[]; compiled: Record<string, unknown> | null });
  } else if (kind === "voice_policy") {
    ({ findings, compiled } = compileVoice(name, content) as unknown as { findings: Finding[]; compiled: Record<string, unknown> | null });
  } else if (kind === "voice_agent") {
    ({ findings, compiled } = compileVoiceAgent(content));
  } else {
    const built = compilePolicy(name, content);
    findings = built.findings;
    compiled = built.compiled as Record<string, unknown> | null;
    if (built.compiled) {
      findings = [...findings, ...host.policyProblems(built.compiled.document).map((p) =>
        finding("runtime", "policy_engine_refused", p, "Adjust the parameters."))];
    }
  }
  const errors = findings.filter((f) => f.severity === "error").length;
  return { findings, errors, compiled: errors === 0 ? compiled : null, validator: VALIDATOR_VERSION, compiler: COMPILER_VERSION };
}

export async function validate(tx: Tx, host: Host, configId: string, version: number) {
  const v = await versionOf(tx, configId, version);
  return check(tx, host, v.kind, v.name, v.content);
}

export async function submit(tx: Tx, host: Host, configId: string, version: number, revision: number) {
  await demand(tx, "config.author");
  const v = await versionOf(tx, configId, version);
  if (v.state !== "draft" || v.revision !== revision) throw refuse("someone else changed this draft since you opened it; open it again");
  const checked = await check(tx, host, v.kind, v.name, v.content);
  if (checked.errors > 0) return { submitted: false as const, ...checked };
  const done = rows(await tx.query(
    `UPDATE app.config_version SET state = 'submitted', compiled = $2, compiler_version = $3, report = $4, revision = revision + 1
     WHERE id = $1 AND revision = $5 RETURNING id`,
    [v.id, JSON.stringify(checked.compiled), COMPILER_VERSION,
      JSON.stringify({ sha256: v.sha256, errors: 0, validator: VALIDATOR_VERSION, findings: checked.findings.slice(0, 50) }), revision]));
  if (done.length === 0) throw refuse("someone else changed this draft since you opened it; open it again");
  return { submitted: true as const, ...checked };
}

export async function diff(tx: Tx, configId: string, from: number, to: number) {
  return { changes: semanticDiff((await versionOf(tx, configId, from)).content, (await versionOf(tx, configId, to)).content) };
}

/** No statement here writes, sends or starts anything: the workflow is walked in memory by Phase 17's state machine. */
export async function simulateVersion(tx: Tx, host: Host, configId: string, version: number, answers: Record<string, string>) {
  const v = await versionOf(tx, configId, version);
  if (v.kind !== "workflow") throw refuse("only a workflow is walked through here; try a policy draft in Policies");
  const built = compileWorkflow(v.content, await host.catalog(tx));
  if (!built.compiled) return { simulated: false as const, findings: built.findings };
  return { simulated: true as const, fidelity: "deterministic local simulation; no runtime, provider or person took part",
    steps: built.compiled.steps, ...simulate(built.compiled, answers, host.machine) };
}

export interface Publication {
  configId: string; version: number; environment: Environment; action: "publish" | "rollback";
  replaces: number | null; reason: string; grantId: string | null;
}

export async function publish(tx: Tx, host: Host, p: Publication) {
  await demand(tx, "config.publish");
  const v = await versionOf(tx, p.configId, p.version);
  if (v.state !== "submitted") throw refuse("only a submitted version can be published");
  // Asked again now: an operation switched off or a policy withdrawn since submission stops it, rollbacks included.
  const checked = await check(tx, host, v.kind, v.name, v.content);
  if (checked.errors > 0) throw refuse(`it can no longer be published: ${checked.findings.find((f) => f.severity === "error")!.message}`);
  if (p.environment === "production") {
    if (!p.grantId) throw refuse("production needs an approval: request one, then publish with its grant");
    const used = await host.consumeGrant(tx, p.grantId, approvalFor(v as Version & { risk: number }));
    if (used !== "consumed") throw refuse(`the grant does not hold: ${used}`);
  }
  await tx.query(
    `INSERT INTO app.config_deployment (tenant_id, config_id, version_id, version, environment, action, replaces, sha256, risk,
       grant_id, actor, reason)
     VALUES (app.current_tenant(), $1, $2, 0, $3, $4, $5, '', 0, $6, app.current_principal(), $7)`,
    [p.configId, v.id, p.environment, p.action, p.replaces, p.grantId, p.reason]);
  if (p.environment !== "production") return { environment: p.environment, version: p.version };

  if (v.kind === "workflow") {
    const defined = await host.defineWorkflow(tx, v.name, (v.compiled as unknown as Compiled).steps, p.reason);
    return { environment: p.environment, version: p.version, workflowVersion: defined.version };
  }
  if (v.kind === "sla_targets") {
    for (const target of (v.compiled as { targets: SlaTarget[] }).targets) await host.saveSla(tx, target);
    return { environment: p.environment, version: p.version };
  }
  // read where it is used (app.voice_policy): the deployment row is the publication
  if (v.kind === "voice_policy" || v.kind === "voice_agent") return { environment: p.environment, version: p.version };
  const policy = await host.createPolicyDraft(tx, (v.compiled as { document: unknown }).document);
  return { environment: p.environment, version: p.version, policyDraft: policy };
}

/** Stops new runs of a published workflow at once. Runs already started keep the steps they started with. */
export async function suspend(tx: Tx, host: Host, configId: string, version: number, reason: string) {
  await demand(tx, "config.publish");
  const v = await versionOf(tx, configId, version);
  if (v.kind !== "workflow" && v.kind !== "voice_agent") {
    throw refuse(v.kind === "policy_parameters" ? "suspend the policy itself in Policies" : "service levels are replaced, not suspended: roll back instead");
  }
  await tx.query(
    `INSERT INTO app.config_deployment (tenant_id, config_id, version_id, version, environment, action, replaces, sha256, risk, actor, reason)
     VALUES (app.current_tenant(), $1, $2, 0, 'production', 'suspend', $3, '', 0, app.current_principal(), $4)`,
    [configId, v.id, version, reason]);
  // a suspended agent is read as absent at once (app.voice_media_agent), including by calls already in progress
  return { suspended: version, retiredWorkflowVersions: v.kind === "workflow" ? await host.retireWorkflow(tx, v.name) : 0 };
}

/** For the worker's metrics: counts across workspaces, with no names and no content. */
export async function configurationStats(maintenance: Tx) {
  return rows<{ metric: string; label: string; n: number }>(await maintenance.query(
    `SELECT 'versions' AS metric, state AS label, count(*)::int AS n FROM app.config_version GROUP BY state
     UNION ALL SELECT 'deployments_last_hour', environment || ':' || action, count(*)::int FROM app.config_deployment
       WHERE at > now() - interval '1 hour' GROUP BY environment, action`));
}

export async function exportVersion(tx: Tx, configId: string, version: number) {
  const v = await versionOf(tx, configId, version);
  return { format: "milesresolve.configuration", schemaVersion: SCHEMA_VERSION, kind: v.kind, name: v.name, version: v.version,
    sha256: v.sha256, content: v.content };
}
