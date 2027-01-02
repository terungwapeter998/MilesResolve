// Phase 16: gathering the facts from records, deciding, and keeping the result. The principal and the workspace come from the
// signed token only; nothing a caller says about who they are, or what was approved, is used.
import { randomUUID } from "node:crypto";
import { fingerprint, type Operation } from "../domain/fingerprint.ts";
import { evaluate, ENGINE_VERSION, type Access, type Facts } from "../domain/engine.ts";
import type { Registered, Rule } from "../domain/risk.ts";

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
const rows = <T>(result: unknown) => (result as { rows: T[] }).rows;
const one = async <T>(tx: Tx, text: string, params?: unknown[]) => rows<T>(await tx.query(text, params))[0];
const requirePermission = (tx: Tx, permission: string) => tx.query("SELECT app.require($1)", [permission]);

export class IdempotencyConflict extends Error {}

export interface AuthorizationRequest extends Operation {
  idempotencyKey: string;
  businessDecisionId?: string;
  correlationId?: string;
}

const RULE = `version, enabled, min_risk AS "minRisk", min_approvals AS "minApprovals", require_mfa AS "requireMfa",
  high_amount_minor::float8 AS "highAmountMinor", critical_amount_minor::float8 AS "criticalAmountMinor",
  business_decision_type AS "businessDecisionType", enforce`;
const DECISION = `id, principal_id AS "principalId", operation, resource_type AS "resourceType", resource_id AS "resourceId",
  fingerprint, outcome, reasons, risk_level AS "riskLevel", risk_factors AS "riskFactors",
  required_approvals AS "requiredApprovals", require_mfa AS "requireMfa", mfa, rule_version AS "ruleVersion",
  engine_version AS "engineVersion", business_decision_id AS "businessDecisionId", on_behalf_of AS "onBehalfOf",
  correlation_id AS "correlationId", evaluated_at AS "evaluatedAt", expires_at AS "expiresAt", expires_at <= now() AS expired`;

async function facts(tx: Tx, request: AuthorizationRequest): Promise<Facts> {
  const operation = await one<Registered>(tx,
    `SELECT operation, resource_type AS "resourceType", permission, risk_floor AS "riskFloor", privileged,
       machine_allowed AS "machineAllowed" FROM ai.authz_operation WHERE operation = $1 AND resource_type = $2`,
    [request.operation, request.resourceType]) ?? null;
  const rule = await one<Rule>(tx,
    `SELECT ${RULE} FROM app.authz_rule WHERE operation = $1 ORDER BY version DESC LIMIT 1`, [request.operation]) ?? null;
  const me = (await one<{ kind: string | null; delegated: boolean; mfa: boolean; access: Access; exists: boolean }>(tx,
    `SELECT (SELECT kind FROM identity.principal WHERE id = app.current_principal()) AS kind,
       EXISTS (SELECT 1 FROM app.delegation d WHERE d.agent_membership = app.current_member() AND d.revoked_at IS NULL
               AND now() < d.expires_at) AS delegated,
       app.current_mfa() AS mfa, app.decide($1) AS access,
       app.authz_resource_exists(app.current_tenant(), $2, $3) AS exists`,
    [operation?.permission ?? "authorization.request", request.resourceType, request.resourceId]))!;
  const action = request.resourceType === "action" && me.exists
    ? await one<{ amount: number | null; mine: boolean; approvals: number }>(tx,
      `SELECT (o.payload ->> 'amountMinor')::float8 AS amount, o.requested_by = app.current_principal() AS mine,
         (SELECT count(DISTINCT a.decided_by)::int FROM app.operation_approval a WHERE a.tenant_id = o.tenant_id
            AND a.operation_id = o.id AND a.decision = 'approved' AND a.payload_sha256 = o.payload_sha256
            AND a.decided_by <> app.current_principal()) AS approvals
       FROM app.operation o WHERE o.id = $1`, [request.resourceId])
    : undefined;
  let businessProblem: string | null = null, businessConditional = false;
  if (rule?.businessDecisionType) {
    const found = (await one<{ problem: string | null; outcome: string | null }>(tx,
      `SELECT app.authz_business_problem(app.current_tenant(), $1, $2::uuid, $3, $4) AS problem,
         (SELECT outcome FROM app.decision_record WHERE id = $2::uuid) AS outcome`,
      [rule.businessDecisionType, request.businessDecisionId ?? null, request.resourceType, request.resourceId]))!;
    businessProblem = found.problem;
    businessConditional = found.outcome === "CONDITIONALLY_ELIGIBLE";
  }
  return {
    operation, rule, principalKind: me.kind ?? "unknown", delegated: me.delegated, access: me.access, mfa: me.mfa,
    resourceExists: me.exists, isRequester: action?.mine ?? false, amountMinor: action?.amount ?? null,
    businessProblem, businessConditional, approvals: action?.approvals ?? 0,
  };
}

/** Decides and records. Asking again with the same key returns the same record; a different request under it is refused. */
export async function authorize(tx: Tx, request: AuthorizationRequest) {
  const digest = fingerprint(request);
  await requirePermission(tx, "authorization.request");
  const earlier = await one<Record<string, unknown> & { fingerprint: string; operation: string; resourceId: string; expired: boolean }>(tx,
    `SELECT ${DECISION} FROM app.authz_decision WHERE principal_id = app.current_principal() AND idempotency_key = $1`,
    [request.idempotencyKey]);
  if (earlier) {
    const same = earlier.operation === request.operation && earlier.resourceId === request.resourceId
      && (request.resourceType === "action" || earlier.fingerprint === digest);
    if (!same) throw new IdempotencyConflict("that key was used for a different request");
    return earlier.expired ? { ...earlier, outcome: "EXPIRED_AUTHORIZATION" } : earlier;
  }
  const known = await facts(tx, request);
  const result = evaluate(known);
  // What has no registered operation cannot be recorded against one: it is answered and nothing is stored.
  if (!known.operation || !result.risk) return { outcome: result.outcome, reasons: result.reasons };
  const id = randomUUID();
  await tx.query(
    `INSERT INTO app.authz_decision (tenant_id, id, idempotency_key, principal_id, principal_kind, operation, resource_type,
       resource_id, fingerprint, business_decision_id, outcome, reasons, risk_level, risk_factors, required_approvals,
       require_mfa, mfa, engine_version, correlation_id, evaluated_at, expires_at)
     VALUES (app.current_tenant(), $1, $2, app.current_principal(), 'human', $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13,
       false, $14, $15, now(), now())`,
    [id, request.idempotencyKey, request.operation, request.resourceType, request.resourceId, digest,
      request.businessDecisionId ?? null, result.outcome, result.reasons, result.risk.level, result.risk.factors,
      result.risk.approvals, result.risk.mfa, ENGINE_VERSION, request.correlationId ?? randomUUID()]);
  return one(tx, `SELECT ${DECISION} FROM app.authz_decision WHERE id = $1`, [id]);
}

export const operations = async (tx: Tx) => rows(await tx.query(
  `SELECT operation, resource_type AS "resourceType", permission, risk_floor AS "riskFloor", privileged,
     machine_allowed AS "machineAllowed", description FROM ai.authz_operation ORDER BY operation`));

/** One's own decisions; with authorization.read, everyone's (the database filters the rows). */
export const decisions = async (tx: Tx) => rows(await tx.query(
  `SELECT ${DECISION} FROM app.authz_decision ORDER BY evaluated_at DESC LIMIT 100`));

/** The record with why it cannot be used now, if anything: that part changes, the record does not. */
export async function decisionDetail(tx: Tx, id: string) {
  const record = await one(tx, `SELECT ${DECISION} FROM app.authz_decision WHERE id = $1`, [id]);
  if (!record) return null;
  const now = await one<{ blockers: string[] }>(tx, "SELECT app.authz_blockers(app.current_tenant(), $1) AS blockers", [id]);
  return { record, blockedBy: now!.blockers };
}

export async function requestApproval(tx: Tx, decisionId: string, reason: string) {
  const id = randomUUID();
  await tx.query(
    `INSERT INTO app.authz_request (tenant_id, id, decision_id, requester, fingerprint, required, reason, expires_at)
     VALUES (app.current_tenant(), $1, $2, app.current_principal(), '', 1, $3, NULL)`, [id, decisionId, reason]);
  return { id };
}

export async function approvalRequests(tx: Tx) {
  await requirePermission(tx, "authorization.read");
  return rows(await tx.query(
    `SELECT r.id, r.decision_id AS "decisionId", r.requester, r.required,
       CASE WHEN r.state = 'pending' AND r.expires_at <= now() THEN 'expired' ELSE r.state END AS state,
       r.reason, r.expires_at AS "expiresAt", d.operation, d.resource_type AS "resourceType", d.resource_id AS "resourceId",
       d.risk_level AS "riskLevel", d.risk_factors AS "riskFactors",
       (SELECT count(*)::int FROM app.authz_vote v WHERE v.request_id = r.id AND v.decision = 'approved') AS approvals
     FROM app.authz_request r JOIN app.authz_decision d ON d.tenant_id = r.tenant_id AND d.id = r.decision_id
     ORDER BY r.created_at DESC LIMIT 100`));
}

export async function claimRequest(tx: Tx, id: string) {
  await changed(tx, "UPDATE app.authz_request SET claimed_by = app.current_principal() WHERE id = $1 RETURNING id", id);
  return { id };
}
export async function cancelRequest(tx: Tx, id: string) {
  await changed(tx, "UPDATE app.authz_request SET state = 'cancelled' WHERE id = $1 RETURNING id", id);
  return { id };
}
// an update that the caller's rights or a wrong id reduce to nothing must not be reported as done
async function changed(tx: Tx, sql: string, id: string) {
  const done = (await tx.query(sql, [id])) as { rows: unknown[] };
  if (done.rows.length === 0) throw new Error("no such approval request");
}
export async function vote(tx: Tx, id: string, decision: "approved" | "rejected" | "revoked", reason: string) {
  await tx.query(
    `INSERT INTO app.authz_vote (tenant_id, request_id, decision, decided_by, mfa, fingerprint, reason)
     VALUES (app.current_tenant(), $1, $2, app.current_principal(), false, '', $3)`, [id, decision, reason]);
  return { id };
}

export async function issueGrant(tx: Tx, decisionId: string, audience: string) {
  const id = randomUUID();
  await tx.query(
    `INSERT INTO app.authz_grant (tenant_id, id, decision_id, principal_id, operation, resource_type, resource_id, fingerprint,
       audience, expires_at)
     VALUES (app.current_tenant(), $1, $2, app.current_principal(), '', '', '', '', $3, now())`, [id, decisionId, audience]);
  return one(tx, `SELECT id, expires_at AS "expiresAt" FROM app.authz_grant WHERE id = $1`, [id]);
}

/** The contract for the code that performs an operation: call it in the transaction that records the attempt. */
export async function consumeGrant(tx: Tx, grantId: string, op: Operation & { fingerprint: string; audience: string }) {
  return (await one<{ result: string }>(tx, "SELECT app.authz_consume($1, $2, $3, $4, $5, $6) AS result",
    [grantId, op.operation, op.resourceType, op.resourceId, op.fingerprint, op.audience]))!.result;
}

export async function grants(tx: Tx) {
  await requirePermission(tx, "authorization.read");
  return rows(await tx.query(
    `SELECT id, decision_id AS "decisionId", principal_id AS "principalId", operation, resource_id AS "resourceId", audience,
       issued_at AS "issuedAt", expires_at AS "expiresAt", consumed_at AS "consumedAt", revoked_at AS "revokedAt",
       revoked_reason AS "revokedReason"
     FROM app.authz_grant ORDER BY issued_at DESC LIMIT 100`));
}

export async function revokeGrant(tx: Tx, id: string, reason: string) {
  const done = rows(await tx.query(
    "UPDATE app.authz_grant SET revoked_at = now(), revoked_reason = $2 WHERE id = $1 AND revoked_at IS NULL RETURNING id", [id, reason]));
  return { revoked: done.length === 1 };
}

export async function rules(tx: Tx) {
  await requirePermission(tx, "authorization.read");
  return rows(await tx.query(`SELECT DISTINCT ON (operation) operation, ${RULE}, reason, created_at AS "createdAt"
    FROM app.authz_rule ORDER BY operation, version DESC`));
}

export interface RuleInput extends Omit<Rule, "version"> { operation: string; reason: string }
export async function setRule(tx: Tx, r: RuleInput) {
  await tx.query(
    `INSERT INTO app.authz_rule (tenant_id, operation, version, enabled, min_risk, min_approvals, require_mfa,
       high_amount_minor, critical_amount_minor, business_decision_type, enforce, reason, created_by)
     VALUES (app.current_tenant(), $1, 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, app.current_principal())`,
    [r.operation, r.enabled, r.minRisk, r.minApprovals, r.requireMfa, r.highAmountMinor, r.criticalAmountMinor,
      r.businessDecisionType, r.enforce, r.reason]);
  return { operation: r.operation };
}

/** Counts across workspaces for monitoring, read with the maintenance login: no identities, no resources. */
export async function authorizationStats(maintenance: Tx) {
  return rows<{ metric: string; label: string; n: number }>(await maintenance.query(
    `SELECT 'outcome' AS metric, outcome AS label, count(*)::int AS n FROM app.authz_decision
       WHERE evaluated_at > now() - interval '1 hour' GROUP BY outcome
     UNION ALL SELECT 'pending', '', count(*)::int FROM app.authz_request WHERE state = 'pending' AND expires_at > now()
     UNION ALL SELECT 'issued', '', count(*)::int FROM app.authz_grant WHERE issued_at > now() - interval '1 hour'
     UNION ALL SELECT 'revoked', '', count(*)::int FROM app.authz_grant WHERE revoked_at > now() - interval '1 hour'`));
}
