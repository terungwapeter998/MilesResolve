// Every interpretation of particular messages with every human correction, for the export of one customer's data.
type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };

export async function interpretationsOf(tx: Tx, receiptIds: readonly string[]): Promise<Record<string, unknown>[]> {
  await tx.query("SELECT app.require('ai.read')");
  return ((await tx.query(
    `SELECT i.id, i.receipt_id AS "receiptId", i.generation, i.status, i.result, i.model, i.created_at AS "createdAt",
       coalesce((SELECT json_agg(json_build_object('result', c.result, 'createdAt', c.created_at) ORDER BY c.seq)
                 FROM app.interpretation_correction c WHERE c.tenant_id = i.tenant_id AND c.interpretation_id = i.id), '[]') AS corrections
     FROM app.interpretation i WHERE i.receipt_id = ANY ($1::uuid[]) ORDER BY i.receipt_id, i.generation`, [receiptIds])) as { rows: Record<string, unknown>[] }).rows;
}
