
export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;
type Decision = "approved" | "rejected" | "revoked";

// The database fills in the bindings, the decider and the expiry, and refuses the person who asked.
async function record(tx: Tx, actionId: string, decision: Decision, reason: string, contentSha256 = "") {
  await tx.query(
    `INSERT INTO app.approval (tenant_id, action_id, decision, content_sha256, endpoint_sha256, decided_by, reason, expires_at)
     VALUES (app.current_tenant(), $1, $2, $3, '', app.current_principal(), $4, now())`,
    [actionId, decision, contentSha256, reason]);
}
/** `contentSha256` is the digest of the text the approver was shown; a different text is refused. */
export const approve = (tx: Tx, actionId: string, contentSha256: string, reason: string) =>
  record(tx, actionId, "approved", reason, contentSha256);
export const reject = (tx: Tx, actionId: string, reason: string) => record(tx, actionId, "rejected", reason);
export const revoke = (tx: Tx, actionId: string, reason: string) => record(tx, actionId, "revoked", reason);

export async function approvalsFor(tx: Tx, actionId: string) {
  await tx.query("SELECT app.require('action.read')");
  return rows(await tx.query(
    `SELECT decision, decided_by AS "decidedBy", reason, expires_at AS "expiresAt", created_at AS "createdAt"
     FROM app.approval WHERE action_id = $1 ORDER BY seq`, [actionId]));
}
