// What a model wrote about particular messages, for the export of one customer's data.
type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };

/** Every proposal for these messages, decided or not. `payload` is null where it has been erased or has passed retention. */
export async function proposalsFor(tx: Tx, receiptIds: readonly string[]): Promise<Record<string, unknown>[]> {
  await tx.query("SELECT app.require('ai.read')");
  return ((await tx.query(
    `SELECT id, receipt_id AS "receiptId", kind, payload, state, risk, risk_reasons AS "riskReasons", review_reason AS "reviewReason",
       created_at AS "createdAt", reviewed_at AS "reviewedAt"
     FROM app.ai_proposal WHERE receipt_id = ANY ($1::uuid[]) ORDER BY created_at, id`, [receiptIds])) as { rows: Record<string, unknown>[] }).rows;
}

/** Conversation summaries that drew on any of these messages. */
export async function summariesFor(tx: Tx, receiptIds: readonly string[]): Promise<Record<string, unknown>[]> {
  await tx.query("SELECT app.require('ai.read')");
  return ((await tx.query(
    `SELECT s.task_id AS "taskId", s.points, s.model, s.created_at AS "createdAt" FROM app.ai_summary s
     WHERE EXISTS (SELECT 1 FROM app.ai_summary_source x WHERE x.tenant_id = s.tenant_id AND x.task_id = s.task_id
                   AND x.receipt_id = ANY ($1::uuid[])) ORDER BY s.created_at, s.task_id`, [receiptIds])) as { rows: Record<string, unknown>[] }).rows;
}
