
export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;
export interface SendPolicy { enabled: boolean; allowHighRisk: boolean; maxPerDay: number; reason: string }

/** The version in force, and the platform's switch. No version means nothing is sent. */
export async function sendPolicy(tx: Tx) {
  await tx.query("SELECT app.require('action.read')");
  const current = rows(await tx.query(
    `SELECT version, enabled, allow_high_risk AS "allowHighRisk", max_per_day AS "maxPerDay", reason, created_at AS "createdAt"
     FROM app.send_policy ORDER BY version DESC LIMIT 1`))[0] ?? null;
  const platform = rows(await tx.query("SELECT state, reason FROM ai.action_type WHERE action = 'reply.send'"))[0] ?? null;
  return { current, platform };
}

export async function setSendPolicy(tx: Tx, p: SendPolicy) {
  await tx.query(
    `INSERT INTO app.send_policy (tenant_id, version, enabled, allow_high_risk, max_per_day, reason, created_by)
     VALUES (app.current_tenant(), 0, $1, $2, $3, $4, app.current_principal())`,
    [p.enabled, p.allowHighRisk, p.maxPerDay, p.reason]);
}

/** What a workflow may refer to right now (Phase 23). Names only: no rules, facts or payloads, so no permission is asked. */
export async function dependencyCatalog(tx: Tx) {
  return {
    operations: rows<{ operation: string; active: boolean }>(await tx.query(
      "SELECT operation, state = 'ACTIVE' AS active FROM ai.operation_type ORDER BY operation")),
    decisionTypes: rows<{ type: string }>(await tx.query(
      `SELECT decision_type AS type FROM app.decision_policy_version WHERE state = 'published'
       UNION SELECT decision_type FROM ai.platform_policy_version WHERE state = 'published' ORDER BY 1`)).map((r) => r.type),
  };
}

export async function decisionsFor(tx: Tx, actionId: string) {
  await tx.query("SELECT app.require('action.read')");
  return rows(await tx.query(
    `SELECT stage, effect, refusals, policy_version AS "policyVersion", created_at AS "createdAt"
     FROM app.policy_decision WHERE action_id = $1 ORDER BY created_at`, [actionId]));
}
