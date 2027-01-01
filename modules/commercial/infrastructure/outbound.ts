// What leaves the billing side: events to the rest of the platform, and notices to the paying customer.
import { createHmac } from "node:crypto";
import { publish, type EventTx } from "../../../libs/events/src/publish.ts";
import { exchange } from "../../../libs/transport/src/https.ts";

interface Db { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

export const waitingWorkspaces = async (maintenance: Db) => rows<{ tenant: string }>(await maintenance.query(
  "SELECT DISTINCT tenant_id AS tenant FROM commercial.outbox WHERE published_at IS NULL LIMIT 50")).map((r) => r.tenant);

/** In one workspace's transaction: the event and the mark that it was published commit together. */
export async function publishWaiting(tx: EventTx): Promise<number> {
  const waiting = rows<{ id: string; type: string; aggregateType: string; aggregateId: string; data: Record<string, unknown>; at: Date }>(
    await tx.query(`SELECT id, type, aggregate_type AS "aggregateType", aggregate_id AS "aggregateId", data, created_at AS at
      FROM commercial.outbox WHERE published_at IS NULL ORDER BY created_at LIMIT 100 FOR UPDATE SKIP LOCKED`));
  for (const e of waiting) {
    await publish(tx, { type: e.type, version: 1, aggregateType: e.aggregateType, aggregateId: e.aggregateId,
      correlationId: e.id, occurredAt: new Date(e.at).toISOString(), data: e.data });
    await tx.query("UPDATE commercial.outbox SET published_at = now() WHERE id = $1", [e.id]);
  }
  return waiting.length;
}

export interface Gateway { url: string; key: string }

/** Posts each waiting notice to the mail gateway, signed, with the notice id so that a repeat can be recognised. "sent"
 * means the gateway accepted it, not that anyone received it. Without a gateway they wait and are read on screen. */
export async function sendNotices(maintenance: Db, gateway: Gateway, send: typeof exchange = exchange): Promise<number> {
  const due = rows<{ id: string; title: string; body: string; email: string; attempts: number }>(await maintenance.query(
    `SELECT n.id, n.title, n.body, a.billing_email AS email, n.attempts FROM commercial.notice n
     JOIN commercial.account_tenant t ON t.tenant_id = n.tenant_id JOIN commercial.account a ON a.id = t.account_id
     WHERE n.state = 'pending' AND n.next_attempt_at <= now() ORDER BY n.next_attempt_at LIMIT 20`));
  for (const n of due) {
    const body = JSON.stringify({ noticeId: n.id, to: n.email, subject: n.title, text: n.body });
    const time = Math.floor(Date.now() / 1000).toString();
    const answer = await send({ method: "POST", url: gateway.url, timeoutMs: 10_000, readLimit: 1024, body: Buffer.from(body),
      headers: { "content-type": "application/json", "x-mr-message-id": n.id, "x-mr-timestamp": time,
        "x-mr-signature": createHmac("sha256", gateway.key).update(`${time}.${n.id}.${body}`).digest("hex") } });
    const accepted = !("error" in answer) && answer.status >= 200 && answer.status < 300;
    // a refusal is final; silence and server faults are tried again, waiting longer each time, eight times in all
    const refused = !("error" in answer) && answer.status >= 400 && answer.status < 500 && answer.status !== 429;
    const state = accepted ? "sent" : refused || n.attempts >= 7 ? "failed" : "pending";
    await maintenance.query(`UPDATE commercial.notice SET state = $2, attempts = attempts + 1,
      sent_at = CASE WHEN $2 = 'sent' THEN now() END, next_attempt_at = now() + make_interval(mins => $3) WHERE id = $1`,
      [n.id, state, 2 ** Math.min(n.attempts, 8)]);
  }
  return due.length;
}
