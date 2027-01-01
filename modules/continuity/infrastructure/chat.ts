// Web chat by invitation. A link carries "<session id>.<secret>"; the secret works once and is exchanged for the session's
// own secret. Only digests are stored. The database decides what the public process may do to a session.
import { createHash, randomBytes } from "node:crypto";
import { ContinuityError } from "./store.ts";

interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(result: unknown) => (result as { rows: T[] }).rows;
const one = <T>(result: unknown) => rows<T>(result)[0];
const digest = (secret: string) => createHash("sha256").update(secret).digest("hex");
const secret = () => randomBytes(18).toString("base64url"); // 144 bits
const unusable = () => new ContinuityError("chat: this session cannot be used");
const LIVE = "state = 'open' AND expires_at > now() AND last_seen_at > now() - interval '30 minutes'";
export const CHAT_PER_MINUTE = 20;

// ---- staff, through the console --------------------------------------------------------------------------------------------
/** Returns the link's fragment once. The customer adds nothing to prove who they are: holding the link is the proof. */
export async function inviteChat(tx: Tx, conversationId: string, connectionId: string, reason: string, hours: number) {
  await tx.query("SELECT app.require('support.work')");
  if (!Number.isInteger(hours) || hours < 1 || hours > 24) throw new ContinuityError("chat: a link lasts at most 24 hours");
  const invite = secret();
  const { id } = one<{ id: string }>(await tx.query(
    `INSERT INTO app.chat_session (tenant_id, conversation_id, connection_id, invite_sha256, reason, invite_expires_at)
     VALUES (app.current_tenant(), $1, $2, $3, $4, now() + make_interval(hours => $5)) RETURNING id`,
    [conversationId, connectionId, digest(invite), reason, hours]))!;
  return { id, link: `/chat#${id}.${invite}` };
}

export async function endChatByStaff(tx: Tx, sessionId: string) {
  await tx.query("SELECT app.require('support.work')");
  const done = one(await tx.query("UPDATE app.chat_session SET state = 'ended' WHERE id = $1 AND state <> 'ended' RETURNING id", [sessionId]));
  if (!done) throw new ContinuityError("chat: no open session of that id");
}

export async function replyInChat(tx: Tx, sessionId: string, body: string) {
  await tx.query("SELECT app.require('support.work')");
  await tx.query("INSERT INTO app.chat_reply (tenant_id, session_id, author, body) VALUES (app.current_tenant(), $1, app.current_principal(), $2)",
    [sessionId, body]);
}

// ---- the customer, through the public intake --------------------------------------------------------------------------------
/** Before any workspace is known. */
export async function chatWorkspace(ingress: Tx, sessionId: string): Promise<string | undefined> {
  return one<{ tenant: string }>(await ingress.query("SELECT tenant_id AS tenant FROM app.chat_route WHERE session_id = $1", [sessionId]))?.tenant;
}

export async function openChat(tx: Tx, sessionId: string, invite: string) {
  const token = secret();
  const done = one(await tx.query(
    `UPDATE app.chat_session SET state = 'open', session_sha256 = $3
     WHERE tenant_id = app.current_tenant() AND id = $1 AND invite_sha256 = $2 AND state = 'invited' AND invite_expires_at > now()
     RETURNING id`, [sessionId, digest(invite), digest(token)]));
  if (!done) throw unusable();
  return { token };
}

/** Takes the session's row lock and counts one message. Returns the connection it arrives on. */
export async function chatSend(tx: Tx, sessionId: string, token: string): Promise<string> {
  const session = one<{ connectionId: string }>(await tx.query(
    `UPDATE app.chat_session SET message_count = message_count + 1
     WHERE tenant_id = app.current_tenant() AND id = $1 AND session_sha256 = $2 AND ${LIVE} AND message_count < 200
     RETURNING connection_id AS "connectionId"`, [sessionId, digest(token)]));
  if (!session) throw unusable();
  const { n } = one<{ n: number }>(await tx.query(
    `SELECT count(*)::int AS n FROM app.chat_message WHERE tenant_id = app.current_tenant() AND session_id = $1
       AND at > now() - interval '1 minute'`, [sessionId]))!;
  if (n >= CHAT_PER_MINUTE) throw Object.assign(new Error("chat: too many messages, wait a minute"), { code: "MR429" });
  return session.connectionId;
}

export async function chatRecorded(tx: Tx, sessionId: string, receiptId: string) {
  await tx.query("INSERT INTO app.chat_message (tenant_id, receipt_id, session_id) VALUES (app.current_tenant(), $1, $2)",
    [receiptId, sessionId]);
}

/** What staff have written since `after` (a count the page already has). Also keeps the session alive. */
export async function chatPoll(tx: Tx, sessionId: string, token: string, after: number, seen = 0) {
  const session = one(await tx.query(
    `UPDATE app.chat_session SET last_seen_at = now() WHERE tenant_id = app.current_tenant() AND id = $1 AND session_sha256 = $2
       AND ${LIVE} RETURNING id`, [sessionId, digest(token)]));
  if (!session) throw unusable();
  if (seen > 0) { // the first `seen` replies were on a visible page
    await tx.query(
      `UPDATE app.chat_reply SET seen_at = now() WHERE tenant_id = app.current_tenant() AND seen_at IS NULL AND id IN
         (SELECT id FROM app.chat_reply WHERE tenant_id = app.current_tenant() AND session_id = $1 AND fetched_at IS NOT NULL
          ORDER BY sent_at, id LIMIT $2)`, [sessionId, seen]);
  }
  const found = rows<{ id: string; body: string | null; at: Date }>(await tx.query(
    `SELECT id, body, sent_at AS at FROM app.chat_reply WHERE tenant_id = app.current_tenant() AND session_id = $1
     ORDER BY sent_at, id OFFSET $2 LIMIT 50`, [sessionId, after]));
  if (found.length) {
    await tx.query("UPDATE app.chat_reply SET fetched_at = now() WHERE tenant_id = app.current_tenant() AND id = ANY($1) AND fetched_at IS NULL",
      [found.map((r) => r.id)]);
  }
  return { replies: found.map(({ body, at }) => ({ text: body ?? "(removed)", at })) };
}

export async function endChat(tx: Tx, sessionId: string, token: string) {
  const done = one(await tx.query(
    `UPDATE app.chat_session SET state = 'ended' WHERE tenant_id = app.current_tenant() AND id = $1 AND session_sha256 = $2 AND ${LIVE}
     RETURNING id`, [sessionId, digest(token)]));
  if (!done) throw unusable();
}

/** Staff's words and customers' files in a chat are kept 30 days. For the worker. */
export async function purgeChatReplies(maintenance: Tx): Promise<number> {
  const count = (r: unknown) => (r as { rowCount?: number }).rowCount ?? 0;
  return count(await maintenance.query("UPDATE app.chat_reply SET body = NULL WHERE has_body AND sent_at < now() - interval '30 days'"))
    + count(await maintenance.query("UPDATE app.chat_attachment SET body = NULL WHERE has_body AND at < now() - interval '30 days'"));
}
