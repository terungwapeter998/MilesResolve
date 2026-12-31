// Approval chains for further actions and for workflow approval steps. The database refuses the requester, a second approval
// by the same person, and anything late.
import type { Tx } from "./store.ts";
const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;
type Decision = "approved" | "rejected" | "revoked";

async function record(tx: Tx, operationId: string, decision: Decision, reason: string, payloadSha256 = "") {
  await tx.query(
    `INSERT INTO app.operation_approval (tenant_id, operation_id, decision, payload_sha256, endpoint_sha256, decided_by, reason)
     VALUES (app.current_tenant(), $1, $2, $3, '', app.current_principal(), $4)`,
    [operationId, decision, payloadSha256, reason]);
}
/** `payloadSha256` is the digest of the arguments the approver was shown. */
export const approveOperation = (tx: Tx, operationId: string, payloadSha256: string, reason: string) =>
  record(tx, operationId, "approved", reason, payloadSha256);
export const rejectOperation = (tx: Tx, operationId: string, reason: string) => record(tx, operationId, "rejected", reason);
export const revokeOperation = (tx: Tx, operationId: string, reason: string) => record(tx, operationId, "revoked", reason);

export async function operationApprovals(tx: Tx, operationId: string) {
  await tx.query("SELECT app.require('action.read')");
  return rows(await tx.query(
    `SELECT decision, decided_by AS "decidedBy", reason, created_at AS "createdAt"
     FROM app.operation_approval WHERE operation_id = $1 ORDER BY seq`, [operationId]));
}

export async function decideWorkflowStep(tx: Tx, runId: string, step: number, approve: boolean, reason: string) {
  await tx.query(
    `INSERT INTO app.workflow_approval (tenant_id, run_id, step, decision, decided_by, reason)
     VALUES (app.current_tenant(), $1, $2, $3, app.current_principal(), $4)`,
    [runId, step, approve ? "approved" : "rejected", reason]);
}

/** For the runner: how one step stands. No permission of a person is involved. */
export async function workflowStepTally(tx: Tx, runId: string, step: number) {
  return rows<{ approved: number; rejected: number }>(await tx.query(
    `SELECT count(*) FILTER (WHERE decision = 'approved')::int AS approved, count(*) FILTER (WHERE decision = 'rejected')::int AS rejected
     FROM app.workflow_approval WHERE run_id = $1 AND step = $2`, [runId, step]))[0]!;
}

export async function workflowApprovals(tx: Tx, runId: string) {
  await tx.query("SELECT app.require('action.read')");
  return rows(await tx.query(
    `SELECT step, decision, decided_by AS "decidedBy", reason, created_at AS "createdAt"
     FROM app.workflow_approval WHERE run_id = $1 ORDER BY seq`, [runId]));
}
