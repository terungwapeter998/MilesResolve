// Further action types: the registry, a workspace's rules for them, and the decisions taken. The refusal rules live in the
// database (app.operation_refusals).
import type { Tx } from "./store.ts";
const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;

export interface OperationRule {
  operation: string; enabled: boolean; maxAmountMinor: number | null; currency: string | null;
  approvalsRequired: number; approvalTtlMinutes: number; maxPerDay: number; reason: string;
}

/** Every type with the platform's switch and the rule in force. No rule means every request is denied. */
export async function operationTypes(tx: Tx) {
  await tx.query("SELECT app.require('action.read')");
  return rows(await tx.query(
    `SELECT t.operation, t.fields, t.state,
       (SELECT jsonb_build_object('version', r.version, 'enabled', r.enabled, 'maxAmountMinor', r.max_amount_minor, 'currency', r.currency,
          'approvalsRequired', r.approvals_required, 'approvalTtlMinutes', r.approval_ttl_minutes, 'maxPerDay', r.max_per_day, 'reason', r.reason)
        FROM app.operation_rule r WHERE r.operation = t.operation ORDER BY r.version DESC LIMIT 1) AS rule
     FROM ai.operation_type t ORDER BY t.operation`));
}

export async function setOperationRule(tx: Tx, r: OperationRule) {
  await tx.query(
    `INSERT INTO app.operation_rule (tenant_id, operation, version, enabled, max_amount_minor, currency, approvals_required,
       approval_ttl_minutes, max_per_day, reason, created_by)
     VALUES (app.current_tenant(), $1, 0, $2, $3, $4, $5, $6, $7, $8, app.current_principal())`,
    [r.operation, r.enabled, r.maxAmountMinor, r.currency, r.approvalsRequired, r.approvalTtlMinutes, r.maxPerDay, r.reason]);
}

export async function operationDecisions(tx: Tx, operationId: string) {
  await tx.query("SELECT app.require('action.read')");
  return rows(await tx.query(
    `SELECT stage, effect, refusals, rule_version AS "ruleVersion", created_at AS "createdAt"
     FROM app.operation_decision WHERE operation_id = $1 ORDER BY created_at`, [operationId]));
}
