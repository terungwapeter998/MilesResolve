// A conversation is the accepted messages of one sender on one connection with no more than 72 hours between one and the next.
// It is worked out when asked and not stored; it is named after its first message. The sender's address is never returned.
// A message whose content is erased has no sender any more, so it drops out.
interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }

export const CONVERSATION_GAP_HOURS = 72;
const PAGE = 50;
const SHOWN = 100; // message ids returned per conversation, the newest

export interface Conversation {
  id: string; connectionId: string; connection: string; messages: number; firstAt: Date; lastAt: Date; receiptIds: string[];
}

/** Latest activity first. `containing` gives the one conversation that holds that message. */
export async function conversations(tx: Tx, options: { page?: number; containing?: string } = {}):
  Promise<{ conversations: Conversation[]; more: boolean }> {
  await tx.query("SELECT app.require('ai.read')");
  const { rows } = (await tx.query(
    `WITH m AS (
       SELECT r.id, r.connection_id, r.received_at,
              coalesce('x:' || s.external_id, 'e:' || lower(s.email), 'p:' || s.phone) AS who
       FROM app.inbound_receipt r
       JOIN app.interaction_sender s ON s.tenant_id = r.tenant_id AND s.receipt_id = r.id
       WHERE r.status = 'accepted'),
     g AS (
       SELECT m.*, CASE WHEN received_at - lag(received_at) OVER w <= make_interval(hours => $1) THEN 0 ELSE 1 END AS starts
       FROM m WHERE who IS NOT NULL
       WINDOW w AS (PARTITION BY connection_id, who ORDER BY received_at, id)),
     n AS (
       SELECT g.*, sum(starts) OVER (PARTITION BY connection_id, who ORDER BY received_at, id) AS part FROM g)
     SELECT (array_agg(n.id ORDER BY n.received_at, n.id))[1] AS id, n.connection_id AS "connectionId", c.label AS connection,
            count(*)::int AS messages, min(n.received_at) AS "firstAt", max(n.received_at) AS "lastAt",
            to_json((array_agg(n.id ORDER BY n.received_at DESC, n.id DESC))[1:$2]) AS "receiptIds"
     FROM n JOIN app.inbound_connection c ON c.id = n.connection_id
     GROUP BY n.connection_id, c.label, n.who, n.part
     HAVING $3::uuid IS NULL OR bool_or(n.id = $3::uuid)
     ORDER BY max(n.received_at) DESC
     LIMIT $4 OFFSET $5`,
    [CONVERSATION_GAP_HOURS, SHOWN, options.containing ?? null, PAGE + 1, (options.page ?? 0) * PAGE])) as { rows: Conversation[] };
  return { conversations: rows.slice(0, PAGE), more: rows.length > PAGE };
}
