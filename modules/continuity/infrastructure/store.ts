// Conversations over the tables of libs/continuity. Permissions and what may never happen are the database's; this gathers
// the facts, applies the rules and records the outcome.
import { createHash, randomBytes } from "node:crypto";
import { evaluate, RULE_VERSION, WINDOW_HOURS, type Candidate, type Verdict } from "../domain/continuity.ts";
import { deliveryOf, orderingDoubts } from "../domain/channels.ts";

export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(result: unknown) => (result as { rows: T[] }).rows;
const one = <T>(result: unknown) => rows<T>(result)[0];
export class ContinuityError extends Error {
  readonly code = "55000";
}

const demand = (tx: Tx, permission: string) => tx.query("SELECT app.require($1)", [permission]);
/** One workspace's associations are made one at a time, so two messages cannot each open the conversation the other wanted. */
const serialize = (tx: Tx) => tx.query("SELECT pg_advisory_xact_lock(hashtextextended('continuity:' || app.current_tenant()::text, 0))");
const SENDER = "coalesce('x:' || s.external_id, 'e:' || lower(s.email), 'p:' || s.phone)";

async function record(tx: Tx, receiptId: string, conversationId: string, verdict: Pick<Verdict, "outcome" | "evidence" | "candidates">) {
  const { id } = one<{ id: string }>(await tx.query(
    `INSERT INTO app.continuity_decision (tenant_id, receipt_id, outcome, evidence, rule_version, conversation_id, candidates)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6) RETURNING id`,
    [receiptId, verdict.outcome, verdict.evidence, RULE_VERSION, conversationId, verdict.candidates]))!;
  await tx.query(
    `INSERT INTO app.conversation_interaction (tenant_id, receipt_id, conversation_id, decision_id)
     VALUES (app.current_tenant(), $1, $2, $3)
     ON CONFLICT (tenant_id, receipt_id) DO UPDATE SET conversation_id = EXCLUDED.conversation_id, decision_id = EXCLUDED.decision_id`,
    [receiptId, conversationId, id]);
  return id;
}

/** Places one message. Asking again changes nothing. */
export async function associate(tx: Tx, receiptId: string): Promise<{ conversationId: string; outcome: string } | null> {
  await serialize(tx);
  const placed = one<{ conversationId: string; outcome: string }>(await tx.query(
    `SELECT i.conversation_id AS "conversationId", d.outcome FROM app.conversation_interaction i
     JOIN app.continuity_decision d ON d.tenant_id = i.tenant_id AND d.id = i.decision_id WHERE i.receipt_id = $1`, [receiptId]));
  if (placed) return placed;
  const m = one<{ connectionId: string; receivedAt: Date; sender: string | null; customerId: string | null; verified: boolean }>(await tx.query(
    `SELECT r.connection_id AS "connectionId", r.received_at AS "receivedAt", ${SENDER} AS sender, l.customer_id AS "customerId",
            EXISTS (SELECT 1 FROM app.customer_identifier k WHERE k.customer_id = l.customer_id AND k.state = 'verified'
              AND ((k.kind = 'email' AND k.value = lower(s.email)) OR (k.kind = 'phone' AND k.value = s.phone)))
              AND n.channel NOT IN ('sms', 'voice') AS verified
     FROM app.inbound_receipt r
     JOIN app.inbound_connection n ON n.tenant_id = r.tenant_id AND n.id = r.connection_id
     LEFT JOIN app.interaction_sender s ON s.tenant_id = r.tenant_id AND s.receipt_id = r.id
     LEFT JOIN app.interaction_customer l ON l.tenant_id = r.tenant_id AND l.receipt_id = r.id
     WHERE r.id = $1 AND r.status = 'accepted'`, [receiptId]));
  if (!m) return null;
  const chat = one<{ conversationId: string; customerId: string | null }>(await tx.query(
    `SELECT c.id AS "conversationId", c.customer_id AS "customerId" FROM app.chat_message g
     JOIN app.chat_session s ON s.tenant_id = g.tenant_id AND s.id = g.session_id
     JOIN app.conversation c ON c.tenant_id = s.tenant_id AND c.id = s.conversation_id
     WHERE g.receipt_id = $1`, [receiptId]));
  const found = rows<Candidate>(await tx.query(
    `SELECT c.id AS "conversationId", c.customer_id AS "customerId",
            coalesce(bool_or(o.connection_id = $1 AND ${SENDER} = $2), false) AS "sameSender",
            coalesce(c.customer_id = $3, false) AS "sameCustomer"
     FROM app.conversation c
     JOIN app.conversation_interaction i ON i.tenant_id = c.tenant_id AND i.conversation_id = c.id
     JOIN app.inbound_receipt o ON o.tenant_id = i.tenant_id AND o.id = i.receipt_id
     LEFT JOIN app.interaction_sender s ON s.tenant_id = o.tenant_id AND s.receipt_id = o.id
     WHERE c.last_activity_at >= $4::timestamptz - make_interval(hours => $5)
     GROUP BY c.tenant_id, c.id
     HAVING coalesce(bool_or(o.connection_id = $1 AND ${SENDER} = $2), false) OR coalesce(c.customer_id = $3, false)`,
    [m.connectionId, m.sender, m.customerId, m.receivedAt, WINDOW_HOURS]));
  const verdict = evaluate({ hasSender: m.sender !== null, customerId: m.customerId, senderVerified: m.verified,
    ...(chat ? { chat } : {}) }, found);
  const conversationId = verdict.join ?? one<{ id: string }>(await tx.query(
    "INSERT INTO app.conversation (tenant_id, last_activity_at) VALUES (app.current_tenant(), $1) RETURNING id", [m.receivedAt]))!.id;
  await record(tx, receiptId, conversationId, verdict);
  return { conversationId, outcome: verdict.outcome };
}

/** Accepted messages not yet placed, oldest first. A message waits a minute so that identity resolution can go first. */
export async function associatePending(tx: Tx, options: { settleSeconds?: number; limit?: number; failed?: (code: string) => void } = {}) {
  const pending = rows<{ id: string }>(await tx.query(
    `SELECT r.id FROM app.inbound_receipt r
     WHERE r.status = 'accepted' AND (r.received_at < now() - make_interval(secs => $1) -- a chat message has no need to wait
       OR EXISTS (SELECT 1 FROM app.chat_message g WHERE g.tenant_id = r.tenant_id AND g.receipt_id = r.id))
       AND NOT EXISTS (SELECT 1 FROM app.conversation_interaction i WHERE i.tenant_id = r.tenant_id AND i.receipt_id = r.id)
     ORDER BY r.received_at, r.id LIMIT $2`, [options.settleSeconds ?? 60, options.limit ?? 100]));
  let placed = 0;
  for (const { id } of pending) {
    // one message that cannot be placed must not hold back the others; it stays waiting and shows in the backlog figures
    await tx.query("SAVEPOINT place");
    try {
      await associate(tx, id);
      await tx.query("RELEASE SAVEPOINT place");
      placed++;
    } catch (error) {
      await tx.query("ROLLBACK TO SAVEPOINT place");
      options.failed?.(String((error as { code?: unknown }).code ?? "error"));
    }
  }
  return placed;
}

/** A person takes a wrongly joined message out into a conversation of its own. Both decisions stay on record. */
export async function separate(tx: Tx, receiptId: string, fromConversationId: string) {
  await demand(tx, "support.work");
  await serialize(tx);
  const m = one<{ receivedAt: Date; others: number }>(await tx.query(
    `SELECT r.received_at AS "receivedAt",
            (SELECT count(*)::int FROM app.conversation_interaction o WHERE o.conversation_id = i.conversation_id AND o.receipt_id <> i.receipt_id) AS others
     FROM app.conversation_interaction i JOIN app.inbound_receipt r ON r.tenant_id = i.tenant_id AND r.id = i.receipt_id
     WHERE i.receipt_id = $1 AND i.conversation_id = $2`, [receiptId, fromConversationId]));
  if (!m) throw new ContinuityError("conversation: that message is not in it");
  if (m.others === 0) throw new ContinuityError("conversation: it is the only message there");
  const { id } = one<{ id: string }>(await tx.query(
    "INSERT INTO app.conversation (tenant_id, last_activity_at) VALUES (app.current_tenant(), $1) RETURNING id", [m.receivedAt]))!;
  await record(tx, receiptId, id, { outcome: "CONTINUITY_REJECTED", evidence: "none", candidates: [fromConversationId] });
  return { conversationId: id };
}

/** For the worker: workspaces with messages waiting. */
export async function pendingWorkspaces(maintenance: Tx) {
  return rows<{ tenant: string }>(await maintenance.query(
    `SELECT DISTINCT r.tenant_id AS tenant FROM app.inbound_receipt r
     WHERE r.status = 'accepted' AND r.received_at > now() - interval '7 days'
       AND NOT EXISTS (SELECT 1 FROM app.conversation_interaction i WHERE i.tenant_id = r.tenant_id AND i.receipt_id = r.id)`));
}

/** Figures across workspaces, with nothing that names one. */
export async function continuityStats(maintenance: Tx) {
  return rows<{ metric: string; n: number }>(await maintenance.query(
    `WITH waiting AS (
       SELECT r.received_at FROM app.inbound_receipt r
       WHERE r.status = 'accepted' AND r.received_at > now() - interval '7 days'
         AND NOT EXISTS (SELECT 1 FROM app.conversation_interaction i WHERE i.tenant_id = r.tenant_id AND i.receipt_id = r.id))
     SELECT 'waiting' AS metric, count(*)::int AS n FROM waiting
     UNION ALL SELECT 'waiting_oldest_seconds', coalesce(extract(epoch FROM now() - min(received_at)), 0)::int FROM waiting
     UNION ALL SELECT 'held_by_people', count(*)::int FROM app.conversation WHERE handling = 'human'
     UNION ALL SELECT 'doubtful_last_day', count(*)::int FROM app.continuity_decision
       WHERE at > now() - interval '1 day' AND outcome IN ('CONTINUITY_CANDIDATE', 'MANUAL_REVIEW_REQUIRED', 'CONFLICTING_EVIDENCE')`));
}

export async function list(tx: Tx) {
  await demand(tx, "support.read");
  return rows<{ id: string; customerId: string | null; handling: string; handler: string | null; lastActivityAt: Date;
    messages: number; channels: string[]; review: boolean }>(await tx.query(
    `SELECT c.id, c.customer_id AS "customerId", c.handling, c.handler, c.last_activity_at AS "lastActivityAt",
            count(*)::int AS messages, array_agg(DISTINCT n.label) AS channels,
            bool_or(d.outcome IN ('CONTINUITY_CANDIDATE', 'MANUAL_REVIEW_REQUIRED', 'CONFLICTING_EVIDENCE')) AS review
     FROM app.conversation c
     JOIN app.conversation_interaction i ON i.tenant_id = c.tenant_id AND i.conversation_id = c.id
     JOIN app.continuity_decision d ON d.tenant_id = i.tenant_id AND d.id = i.decision_id
     JOIN app.inbound_receipt r ON r.tenant_id = i.tenant_id AND r.id = i.receipt_id
     JOIN app.inbound_connection n ON n.tenant_id = r.tenant_id AND n.id = r.connection_id
     GROUP BY c.tenant_id, c.id ORDER BY c.last_activity_at DESC, c.id LIMIT 100`));
}

/** The conversation rebuilt from records: no message content, and what is missing or doubtful is said. */
export async function context(tx: Tx, id: string) {
  await demand(tx, "support.read");
  const conversation = one<{ id: string; customerId: string | null; handling: string; handler: string | null; epoch: number }>(await tx.query(
    `SELECT id, customer_id AS "customerId", handling, handler, handling_epoch AS epoch FROM app.conversation WHERE id = $1`, [id]));
  if (!conversation) return null;
  const messages = rows<{ receiptId: string; connectionId: string; channel: string; kind: string; receivedAt: Date; signedAt: Date;
    erased: boolean; providerId: string; outcome: string; evidence: string; candidates: string[]; decidedBy: string | null }>(await tx.query(
    `SELECT r.id AS "receiptId", r.connection_id AS "connectionId", n.label AS channel, n.channel AS kind, r.received_at AS "receivedAt",
            r.signed_at AS "signedAt", NOT r.has_body AS erased, r.provider_message_id AS "providerId",
            d.outcome, d.evidence, d.candidates, d.decided_by AS "decidedBy"
     FROM app.conversation_interaction i
     JOIN app.continuity_decision d ON d.tenant_id = i.tenant_id AND d.id = i.decision_id
     JOIN app.inbound_receipt r ON r.tenant_id = i.tenant_id AND r.id = i.receipt_id
     JOIN app.inbound_connection n ON n.tenant_id = r.tenant_id AND n.id = r.connection_id
     WHERE i.conversation_id = $1 ORDER BY r.received_at, r.id LIMIT 200`, [id]));
  const doubts = orderingDoubts(messages);
  const replies = rows<{ operationId: string; state: string; at: Date; requestedBy: string; reports: string[];
    fallbackFor: string | null; held: boolean }>(await tx.query(
    `SELECT DISTINCT o.id AS "operationId", o.state, o.created_at AS at, o.requested_by AS "requestedBy",
            app.reply_reports(o.id) AS reports, app.fallback_held(o.tenant_id, o.id) AS held,
            (SELECT f.primary_id FROM app.reply_fallback f WHERE f.tenant_id = o.tenant_id AND f.operation_id = o.id) AS "fallbackFor"
     FROM app.conversation_interaction i
     JOIN app.case_interaction k ON k.tenant_id = i.tenant_id AND k.receipt_id = i.receipt_id
     JOIN app.case_operation co ON co.tenant_id = k.tenant_id AND co.case_id = k.case_id AND co.kind = 'message'
     JOIN app.operation o ON o.tenant_id = co.tenant_id AND o.id = co.operation_id
     JOIN app.inbound_receipt r ON r.tenant_id = i.tenant_id AND r.id = i.receipt_id AND r.provider_message_id = o.payload ->> 'inReplyTo'
     WHERE i.conversation_id = $1 ORDER BY o.created_at`, [id]));
  const handoffs = rows<{ id: string; state: string; channel: string; expiresAt: Date }>(await tx.query(
    `SELECT h.id, CASE WHEN h.state = 'ready' AND h.expires_at <= now() THEN 'expired' ELSE h.state END AS state,
            n.label AS channel, h.expires_at AS "expiresAt"
     FROM app.channel_handoff h JOIN app.inbound_connection n ON n.tenant_id = h.tenant_id AND n.id = h.to_connection_id
     WHERE h.conversation_id = $1 ORDER BY h.created_at DESC`, [id]));
  const preferences = conversation.customerId === null ? [] : rows<{ channel: string; status: string; source: string; at: Date }>(await tx.query(
    `SELECT DISTINCT ON (channel) channel, status, source, at FROM app.contact_preference WHERE customer_id = $1
     ORDER BY channel, seq DESC`, [conversation.customerId]));
  // what may be written on, by channel kind; unknown when no customer is known
  const writable = conversation.customerId === null ? [] : rows<{ channel: string; withdrawn: boolean }>(await tx.query(
    `SELECT k AS channel, app.contact_withdrawn($1, k) AS withdrawn
     FROM unnest(ARRAY['email', 'webhook', 'webchat', 'sms', 'voice', 'social']) AS k`, [conversation.customerId]));
  const attachments = rows<{ id: string; sessionId: string; filename: string; contentType: string; scan: string; removed: boolean; at: Date }>(await tx.query(
    `SELECT a.id, a.session_id AS "sessionId", a.filename, a.content_type AS "contentType", a.scan, NOT a.has_body AS removed, a.at
     FROM app.chat_attachment a JOIN app.chat_session s ON s.tenant_id = a.tenant_id AND s.id = a.session_id
     WHERE s.conversation_id = $1 ORDER BY a.at LIMIT 100`, [id]));
  const chats = rows<{ id: string; state: string; createdAt: Date; messages: number }>(await tx.query(
    `SELECT id, CASE WHEN state = 'invited' AND invite_expires_at <= now() THEN 'expired'
              WHEN state = 'open' AND (expires_at <= now() OR last_seen_at <= now() - interval '30 minutes') THEN 'expired'
              ELSE state END AS state, created_at AS "createdAt", message_count AS messages
     FROM app.chat_session WHERE conversation_id = $1 ORDER BY created_at DESC LIMIT 20`, [id]));
  const chatReplies = rows<{ sessionId: string; author: string; body: string | null; at: Date; fetched: boolean; seen: boolean }>(await tx.query(
    `SELECT p.session_id AS "sessionId", p.author, p.body, p.sent_at AS at, p.fetched_at IS NOT NULL AS fetched, p.seen_at IS NOT NULL AS seen
     FROM app.chat_reply p JOIN app.chat_session s ON s.tenant_id = p.tenant_id AND s.id = p.session_id
     WHERE s.conversation_id = $1 ORDER BY p.sent_at LIMIT 200`, [id]));
  return {
    conversation, writable, chats, chatReplies, attachments,
    messages: messages.map(({ providerId: _p, connectionId: _c, ...m }, i) => ({ ...m, doubts: doubts[i]! })),
    replies: replies.map((r) => ({ ...r, delivery: deliveryOf(r.state, r.reports) })),
    handoffs, preferences,
    complete: !messages.some((m) => m.erased) && messages.length < 200,
    missing: [...(messages.some((m) => m.erased) ? ["some message content has been erased"] : []),
      ...(messages.length >= 200 ? ["only the first 200 messages are shown"] : [])],
  };
}

/** Which epoch the caller saw: two people cannot both take the same conversation. */
export async function setHandling(tx: Tx, id: string, human: boolean, epoch: number) {
  await demand(tx, "support.work");
  const done = one<{ epoch: number }>(await tx.query(
    `UPDATE app.conversation SET handling = $2, handler = CASE WHEN $2 = 'human' THEN app.current_principal() END
     WHERE id = $1 AND handling_epoch = $3 RETURNING handling_epoch AS epoch`, [id, human ? "human" : "automated", epoch]));
  if (!done) throw new ContinuityError("conversation: who has it changed since you looked");
  return done;
}

const digest = (code: string) => createHash("sha256").update(code).digest("hex");

/** Returns the code once. Only its digest is kept. */
export async function offerHandoff(tx: Tx, conversationId: string, toConnectionId: string, reason: string, hours: number) {
  await demand(tx, "support.work");
  if (!Number.isInteger(hours) || hours < 1 || hours > 72) throw new ContinuityError("handoff: a code lasts at most 72 hours");
  const code = randomBytes(15).toString("base64url"); // 120 bits
  // a new offer replaces the open one on that channel, expired or not: only the latest code works
  await tx.query("UPDATE app.channel_handoff SET state = 'cancelled' WHERE conversation_id = $1 AND to_connection_id = $2 AND state = 'ready'",
    [conversationId, toConnectionId]);
  const made = one<{ id: string; expiresAt: Date }>(await tx.query(
    `INSERT INTO app.channel_handoff (tenant_id, conversation_id, to_connection_id, code_sha256, reason, created_by, expires_at)
     VALUES (app.current_tenant(), $1, $2, $3, $4, app.current_principal(), now() + make_interval(hours => $5))
     RETURNING id, expires_at AS "expiresAt"`, [conversationId, toConnectionId, digest(code), reason, hours]))!;
  return { ...made, code };
}

export async function cancelHandoff(tx: Tx, id: string) {
  await demand(tx, "support.work");
  const done = one(await tx.query("UPDATE app.channel_handoff SET state = 'cancelled' WHERE id = $1 AND state = 'ready' RETURNING id", [id]));
  if (!done) throw new ContinuityError("handoff: no open offer of that id");
}

/** The message that carries the code joins the conversation it was offered from. The source conversation is untouched until then. */
export async function redeemHandoff(tx: Tx, receiptId: string, code: string) {
  await demand(tx, "support.work");
  await serialize(tx);
  const done = one<{ conversationId: string }>(await tx.query(
    `UPDATE app.channel_handoff SET state = 'completed', receipt_id = $2
     WHERE code_sha256 = $1 AND state = 'ready' RETURNING conversation_id AS "conversationId"`, [digest(code.trim()), receiptId]));
  // one message for a wrong, used and cancelled code: none of them says which
  if (!done) throw new ContinuityError("handoff: that code cannot be used");
  await record(tx, receiptId, done.conversationId, { outcome: "CONTINUITY_CONFIRMED", evidence: "handoff_code", candidates: [] });
  return done;
}

/** A person's own judgement that a message belongs to a conversation. Different customers are still refused. */
export async function confirm(tx: Tx, receiptId: string, conversationId: string) {
  await demand(tx, "support.work");
  await serialize(tx);
  await record(tx, receiptId, conversationId, { outcome: "CONTINUITY_CONFIRMED", evidence: "human_confirmed", candidates: [] });
}

export async function recordPreference(tx: Tx, customerId: string, channel: string, status: string, source: string) {
  await demand(tx, "support.work");
  await tx.query(
    `INSERT INTO app.contact_preference (tenant_id, customer_id, channel, status, source, recorded_by)
     VALUES (app.current_tenant(), $1, $2, $3, $4, app.current_principal())`, [customerId, channel, status, source]);
}
