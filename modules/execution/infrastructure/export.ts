// Operations a model suggested from particular messages, for the export of one customer's data.
type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };

export async function suggestionsFor(tx: Tx, receiptIds: readonly string[]): Promise<Record<string, unknown>[]> {
  await tx.query("SELECT app.require('ai.read')");
  return ((await tx.query(
    `SELECT id, receipt_id AS "receiptId", operation, payload, note, state, created_at AS "createdAt"
     FROM app.operation_suggestion WHERE receipt_id = ANY ($1::uuid[]) ORDER BY created_at, id`, [receiptIds])) as { rows: Record<string, unknown>[] }).rows;
}
