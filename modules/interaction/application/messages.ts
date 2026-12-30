// What a signed-in person sees of received messages. The words themselves are read separately, through the content login.
type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

export interface Message {
  id: string; connectionId: string; connection: string; channel: string; status: "accepted" | "quarantined"; reason: string | null;
  receivedAt: Date; hasBody: boolean; correlationId: string;
}
const COLUMNS = `r.id, r.connection_id AS "connectionId", c.label AS connection, c.channel, r.status, r.reason,
  r.received_at AS "receivedAt", r.has_body AS "hasBody", r.correlation_id AS "correlationId"`;
const FROM = "FROM app.inbound_receipt r JOIN app.inbound_connection c ON c.tenant_id = r.tenant_id AND c.id = r.connection_id";

/** Newest first. `before` is the receivedAt of the last one seen. */
export async function listMessages(tx: Tx, o: { quarantined: boolean; before: Date | null }): Promise<Message[]> {
  await tx.query("SELECT app.require('customer.read')");
  return rows<Message>(await tx.query(
    `SELECT ${COLUMNS} ${FROM} WHERE ($1::boolean IS FALSE OR r.status = 'quarantined')
       AND ($2::timestamptz IS NULL OR r.received_at < $2) ORDER BY r.received_at DESC LIMIT 100`, [o.quarantined, o.before]));
}

export async function messageMeta(tx: Tx, receiptId: string): Promise<Message> {
  await tx.query("SELECT app.require('customer.read')");
  const found = rows<Message>(await tx.query(`SELECT ${COLUMNS} ${FROM} WHERE r.id = $1`, [receiptId]))[0];
  if (!found) throw new Error("no such message");
  return found;
}

/** Records that this person read the message, and says who it claims to be from. Call before reading its words. */
export async function openMessage(tx: Tx, receiptId: string) {
  const message = await messageMeta(tx, receiptId);
  await tx.query("INSERT INTO app.content_access (tenant_id, receipt_id) VALUES (app.current_tenant(), $1)", [receiptId]);
  const sender = rows<{ name: string | null; email: string | null; phone: string | null; externalId: string | null }>(await tx.query(
    `SELECT name, email, phone, external_id AS "externalId" FROM app.interaction_sender WHERE receipt_id = $1`, [receiptId]))[0] ?? null;
  return { message, sender };
}
