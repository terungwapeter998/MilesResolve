// Stores a message typed into an invited web chat as an ordinary received message, so cases and triage treat it like any
// other. The caller has already established the session, in the same transaction.
import { createHash, randomUUID } from "node:crypto";
import { publish } from "../../../libs/events/src/publish.ts";
import { NORMALIZATION_VERSION } from "./ingest.ts";

interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const one = <T>(r: unknown) => (r as { rows: T[] }).rows[0];

/** Returns null when this message id was already stored. */
export async function recordChatMessage(tx: Tx, m: { connectionId: string; sessionId: string; messageId: string; text: string }):
  Promise<string | null> {
  const body = Buffer.from(JSON.stringify({ text: m.text }), "utf8");
  const sha = createHash("sha256").update(body).digest("hex");
  const correlationId = randomUUID();
  const inserted = one<{ id: string }>(await tx.query(
    `INSERT INTO app.inbound_receipt (tenant_id, connection_id, provider_message_id, body_sha256, content_type, body,
       signed_at, secret_slot, normalization_version, status, correlation_id)
     VALUES (app.current_tenant(), $1, $2, $3, 'application/json', $4, now(), 0, $5, 'accepted', $6)
     ON CONFLICT (tenant_id, connection_id, provider_message_id) DO NOTHING RETURNING id`,
    [m.connectionId, `chat-${m.sessionId}-${m.messageId}`, sha, body, NORMALIZATION_VERSION, correlationId]));
  if (!inserted) return null;
  // who is speaking is this chat session and nothing more: a link can be forwarded
  await tx.query("INSERT INTO app.interaction_sender (tenant_id, receipt_id, external_id, verified) VALUES (app.current_tenant(), $1, $2, false)",
    [inserted.id, `chat:${m.sessionId}`]);
  await publish(tx, { type: "interaction.received", version: 2, aggregateType: "inbound_receipt", aggregateId: inserted.id,
    correlationId, data: { receiptId: inserted.id, connectionId: m.connectionId, channel: "webchat", bodySha256: sha } });
  return inserted.id;
}
