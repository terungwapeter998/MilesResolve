// BC-03 answers who an interaction says it is from, so that other modules never read its tables or content.
import type { Sender } from "../domain/sender.ts";

export async function senderFor(tx: { query(text: string, params?: unknown[]): Promise<unknown> }, receiptId: string): Promise<Sender | undefined> {
  const r = await tx.query("SELECT external_id, email, phone, name, verified FROM app.interaction_sender WHERE receipt_id = $1", [receiptId]);
  const row = (r as { rows: Record<string, string | boolean | null>[] }).rows[0];
  if (!row) return undefined;
  const { external_id, verified, ...rest } = row;
  const known = Object.entries({ ...rest, externalId: external_id }).filter(([, v]) => v !== null);
  return { ...Object.fromEntries(known), verified: verified === true } as Sender;
}
