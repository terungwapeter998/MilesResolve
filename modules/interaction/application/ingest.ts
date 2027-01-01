// Receive -> route -> verify -> record. The receipt and its event commit together, and only then is the sender told "accepted".
import { createHash, randomUUID } from "node:crypto";
import { withTenant, type Pool } from "../../../libs/tenant-context/src/with-tenant.ts";
import { publish } from "../../../libs/events/src/publish.ts";
import { verifyWebhook } from "../domain/webhook.ts";
import { senderOf } from "../domain/sender.ts";

export const NORMALIZATION_VERSION = 1;

export type IngestOutcome =
  | { kind: "accepted" | "duplicate" | "quarantined"; receiptId: string }
  | { kind: "conflict" | "unauthenticated" | "rate_limited" | "unsupported" | "unavailable" };
export interface IngestRequest {
  connectionId: string; headers: Record<string, string | string[] | undefined>; body: Uint8Array; contentType: string;
}
export interface IngestDeps {
  ingressPool: Pool & { query(text: string, params?: unknown[]): Promise<unknown> }; // role mr_ingress
  secrets(ref: string): Promise<string[]>;                                             // current first
  mintToken(tenantId: string): string;
  now?(): number;
  maxPendingPerTenant?: number; // pending deliveries a tenant may have before new interactions wait at the sender
  log?(name: string, fields: Record<string, string | number>): void;
}
type SignedChannel = "webhook" | "email" | "sms" | "voice" | "social"; // those that arrive as signed posts
interface Connection { tenant_id: string; channel: SignedChannel | "webchat"; secret_ref: string; max_per_minute: number }
const CONTENT_TYPE = { webhook: "application/json", email: "message/rfc822", sms: "application/json", voice: "application/json",
  social: "application/json" } as const;
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

// "Readable" is all that is judged here: a JSON object, or a message with a header block that names a sender.
// Content is not interpreted; that belongs to the consuming phases.
function readable(channel: SignedChannel, body: Uint8Array): boolean {
  if (channel === "email") {
    const head = Buffer.from(body.subarray(0, 65_536)).toString("latin1");
    const end = head.search(/\r?\n\r?\n/);
    return end > 0 && /^from[ \t]*:/im.test(head.slice(0, end));
  }
  try {
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
    return typeof value === "object" && value !== null && !Array.isArray(value);
  } catch {
    return false;
  }
}

// Counting is as dear as the backlog is long, so each process re-counts a tenant at most every five seconds.
const backlogs = new WeakMap<IngestDeps, Map<string, { until: number; over: boolean }>>();
async function overBacklog(deps: IngestDeps, tenantId: string, tx: { query(text: string, params: unknown[]): Promise<unknown> }) {
  let seen = backlogs.get(deps);
  if (!seen) backlogs.set(deps, (seen = new Map()));
  const known = seen.get(tenantId);
  if (known && known.until > Date.now()) return known.over;
  const limit = deps.maxPendingPerTenant ?? 100_000;
  const counted = await tx.query(
    `SELECT count(*)::int AS n FROM (SELECT 1 FROM app.event_delivery
       WHERE tenant_id = app.current_tenant() AND state = 'pending' LIMIT $1) x`, [limit]);
  const over = (counted as { rows: { n: number }[] }).rows[0]!.n >= limit;
  seen.set(tenantId, { until: Date.now() + 5_000, over });
  return over;
}

export async function ingest(deps: IngestDeps, request: IngestRequest): Promise<IngestOutcome> {
  const log = deps.log ?? (() => {});
  const reject = (reason: string, kind: "unauthenticated" | "rate_limited" | "conflict" | "unsupported") => {
    log("ingest.rejected", { reason, connectionId: request.connectionId });
    return { kind } as const;
  };
  // The tenant comes from this row, never from anything the sender says.
  const connection = rows<Connection>(await deps.ingressPool.query(
    "SELECT tenant_id, channel, secret_ref, max_per_minute FROM app.inbound_connection WHERE id = $1 AND state = 'active'",
    [request.connectionId]))[0];
  // a chat connection takes messages only from invited sessions, never signed posts
  if (!connection || connection.channel === "webchat") return reject("unknown_connection", "unauthenticated");
  const channel = connection.channel;
  const now = deps.now?.() ?? Math.floor(Date.now() / 1000);
  const verified = verifyWebhook({ secrets: await deps.secrets(connection.secret_ref), headers: request.headers, body: request.body, now });
  if (!verified.ok) return reject(verified.reason, "unauthenticated");

  const contentType = CONTENT_TYPE[channel];
  if (request.contentType !== contentType) return reject("content_type", "unsupported");
  const sha = createHash("sha256").update(request.body).digest("hex");
  const outcome = await withTenant(deps.ingressPool, deps.mintToken(connection.tenant_id), async (tx): Promise<IngestOutcome> => {
    const existing = async () => rows<{ id: string; body_sha256: string }>(await tx.query(
      "SELECT id, body_sha256 FROM app.inbound_receipt WHERE tenant_id = app.current_tenant() AND connection_id = $1 AND provider_message_id = $2",
      [request.connectionId, verified.messageId]))[0];
    const repeat = (found: { id: string; body_sha256: string }): IngestOutcome =>
      found.body_sha256 === sha ? { kind: "duplicate", receiptId: found.id } : { kind: "conflict" };
    const before = await existing();
    if (before) return repeat(before); // a redelivery is answered even when the connection is over its rate

    // ponytail: counts rows per request and concurrent requests can overshoot slightly; a counter row if this ever matters
    const recent = rows<{ n: number }>(await tx.query(
      `SELECT count(*)::int AS n FROM app.inbound_receipt WHERE tenant_id = app.current_tenant() AND connection_id = $1
         AND received_at > now() - interval '1 minute'`, [request.connectionId]))[0]!.n;
    if (recent >= connection.max_per_minute) return { kind: "rate_limited" };
    if (await overBacklog(deps, connection.tenant_id, tx)) return { kind: "rate_limited" };

    const valid = readable(channel, request.body);
    const correlationId = randomUUID();
    const inserted = rows<{ id: string }>(await tx.query(
      `INSERT INTO app.inbound_receipt (tenant_id, connection_id, provider_message_id, body_sha256, content_type, body,
         signed_at, secret_slot, normalization_version, status, reason, correlation_id)
       VALUES (app.current_tenant(), $1, $2, $3, $11, $4, to_timestamp($5), $6, $7, $8, $9, $10)
       ON CONFLICT (tenant_id, connection_id, provider_message_id) DO NOTHING RETURNING id`,
      [request.connectionId, verified.messageId, sha, Buffer.from(request.body), verified.timestamp, verified.secretSlot,
        NORMALIZATION_VERSION, valid ? "accepted" : "quarantined", valid ? null : "unreadable_body", correlationId, contentType]))[0];
    if (!inserted) return repeat((await existing())!); // the same message arrived at the same moment and committed first
    if (!valid) return { kind: "quarantined", receiptId: inserted.id };
    const sender = senderOf(channel, request.body);
    if (sender) {
      await tx.query(`INSERT INTO app.interaction_sender (tenant_id, receipt_id, external_id, email, phone, name, verified)
                      VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6)`,
        [inserted.id, sender.externalId ?? null, sender.email ?? null, sender.phone ?? null, sender.name ?? null, sender.verified]);
    }
    await publish(tx, {
      // version 1 names only the first two channels
      type: "interaction.received", version: channel === "webhook" || channel === "email" ? 1 : 2, aggregateType: "inbound_receipt", aggregateId: inserted.id, correlationId,
      data: { receiptId: inserted.id, connectionId: request.connectionId, channel: connection.channel, bodySha256: sha },
    });
    return { kind: "accepted", receiptId: inserted.id };
  });
  if (outcome.kind === "rate_limited" || outcome.kind === "conflict") return reject(outcome.kind, outcome.kind);
  log(`ingest.${outcome.kind}`, { connectionId: request.connectionId, tenantId: connection.tenant_id });
  return outcome;
}
