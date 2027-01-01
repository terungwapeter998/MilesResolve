// Gateway delivery reports and held fallback replies.
import { ContinuityError } from "./store.ts";

interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(result: unknown) => (result as { rows: T[] }).rows;
export const REPORTS = ["delivered", "read", "failed"] as const;

/** Stored once. Returns "rate_limited" past the connection's own limit. */
export async function recordDeliveryReport(tx: Tx, r: { connectionId: string; operationId: string; status: string; maxPerMinute: number }):
  Promise<"accepted" | "duplicate" | "rate_limited"> {
  const { n } = rows<{ n: number }>(await tx.query(
    `SELECT count(*)::int AS n FROM app.delivery_receipt WHERE tenant_id = app.current_tenant() AND connection_id = $1
       AND received_at > now() - interval '1 minute'`, [r.connectionId]))[0]!;
  if (n >= r.maxPerMinute) return "rate_limited";
  const stored = rows(await tx.query(
    `INSERT INTO app.delivery_receipt (tenant_id, operation_id, connection_id, status) VALUES (app.current_tenant(), $1, $2, $3)
     ON CONFLICT DO NOTHING RETURNING status`, [r.operationId, r.connectionId, r.status]));
  return stored.length ? "accepted" : "duplicate";
}

export async function arrangeFallback(tx: Tx, operationId: string, primaryId: string) {
  await tx.query("SELECT app.require('support.work')");
  if (operationId === primaryId) throw new ContinuityError("fallback: choose two different replies");
  await tx.query(
    "INSERT INTO app.reply_fallback (tenant_id, operation_id, primary_id, created_by) VALUES (app.current_tenant(), $1, $2, app.current_principal())",
    [operationId, primaryId]);
}
