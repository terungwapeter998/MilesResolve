// Read through the content login (libs/interaction/sql/004), inside the tenant. NULL when erased, quarantined or not readable text.
import { textOf } from "../domain/text.ts";

export async function textFor(tx: { query(text: string, params?: unknown[]): Promise<unknown> }, receiptId: string): Promise<string | null> {
  const r = await tx.query("SELECT content_type, body FROM app.inbound_receipt WHERE id = $1 AND status = 'accepted'", [receiptId]);
  const row = (r as { rows: { content_type: string; body: Buffer | null }[] }).rows[0];
  return row?.body ? textOf(row.content_type, row.body) : null;
}
