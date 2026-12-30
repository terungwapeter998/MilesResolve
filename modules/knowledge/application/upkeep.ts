// Keeping knowledge in order: what needs looking at again, what a search returned, and which citations no longer hold.
interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;
const read = (tx: Tx) => tx.query("SELECT app.require('knowledge.read')");

/** How far ahead a reminder looks. */
export const REMINDER_DAYS = 30;

export async function setReviewBy(tx: Tx, documentId: string, date: string): Promise<void> {
  await tx.query("SELECT app.require('knowledge.write')");
  const made = rows(await tx.query(
    `INSERT INTO app.knowledge_review (tenant_id, document_id, review_by, set_by)
     SELECT tenant_id, id, $2::date, app.current_principal() FROM app.knowledge_document WHERE id = $1 RETURNING id`,
    [documentId, date]));
  if (made.length === 0) throw new Error("no such document");
}

/**
 * Documents due for review, and published versions that end soon or have ended with nothing taking over. Someone who may only
 * read sees only versions still being served, so never the ended ones.
 */
export async function reminders(tx: Tx) {
  await read(tx);
  const reviews = rows(await tx.query(
    `SELECT d.id AS "documentId", d.title, to_char(r.review_by, 'YYYY-MM-DD') AS "reviewBy", r.review_by < current_date AS overdue
     FROM app.knowledge_document d
     JOIN LATERAL (SELECT x.review_by FROM app.knowledge_review x WHERE x.tenant_id = d.tenant_id AND x.document_id = d.id
                   ORDER BY x.seq DESC LIMIT 1) r ON true
     WHERE r.review_by <= current_date + $1::int
     ORDER BY r.review_by LIMIT 100`, [REMINDER_DAYS]));
  const expiring = rows(await tx.query(
    `SELECT v.id AS "versionId", d.id AS "documentId", d.title, v.number, v.effective_until AS "effectiveUntil",
            v.effective_until <= now() AS ended
     FROM app.knowledge_version v
     JOIN app.knowledge_document d ON d.tenant_id = v.tenant_id AND d.id = v.document_id
     WHERE v.state = 'published' AND v.replaced_from IS NULL AND v.effective_until <= now() + make_interval(days => $1)
     ORDER BY v.effective_until LIMIT 100`, [REMINDER_DAYS]));
  return { reviews, expiring };
}

/** The latest searches this person may see: their own, or everyone's for a publisher. The question itself is not kept. */
export async function retrievals(tx: Tx) {
  await read(tx);
  return rows(await tx.query(
    `SELECT id, purpose, strategy, created_at AS "createdAt", jsonb_array_length(passages) AS returned,
            principal = app.current_principal() AS mine
     FROM app.knowledge_retrieval ORDER BY created_at DESC LIMIT 100`));
}

/** What one search returned, in order, and whether each passage is still being served. */
export async function retrieval(tx: Tx, id: string) {
  await read(tx);
  const [found] = rows<Record<string, unknown>>(await tx.query(
    `SELECT id, purpose, strategy, query_sha256 AS "querySha256", created_at AS "createdAt"
     FROM app.knowledge_retrieval WHERE id = $1`, [id]));
  if (!found) throw new Error("no such retrieval");
  const passages = rows(await tx.query(
    `SELECT e.p ->> 'passageId' AS "passageId", e.p ->> 'digest' AS digest, d.title, v.number, k.heading, k.body AS text,
            coalesce(app.knowledge_is_current(v), false) AS "stillServed"
     FROM app.knowledge_retrieval r
     CROSS JOIN LATERAL jsonb_array_elements(r.passages) WITH ORDINALITY AS e(p, ord)
     LEFT JOIN app.knowledge_passage k ON k.tenant_id = r.tenant_id AND k.id = (e.p ->> 'passageId')::uuid
     LEFT JOIN app.knowledge_version v ON v.tenant_id = k.tenant_id AND v.id = k.version_id
     LEFT JOIN app.knowledge_document d ON d.tenant_id = v.tenant_id AND d.id = v.document_id
     WHERE r.id = $1 ORDER BY e.ord`, [id]));
  return { ...found, passages };
}

/** Of these versions, those that may no longer be cited to a customer: withdrawn, replaced, ended or their source revoked. */
export async function noLongerCitable(tx: Tx, versionIds: readonly string[]): Promise<Set<string>> {
  await read(tx);
  const good = new Set(rows<{ id: string }>(await tx.query(
    `SELECT v.id FROM app.knowledge_version v
     WHERE v.id = ANY ($1::uuid[]) AND v.audience = 'customer' AND app.knowledge_is_current(v)`, [versionIds])).map((r) => r.id));
  return new Set(versionIds.filter((id) => !good.has(id)));
}

/** Figures for the worker's metrics, over all tenants. Run as mr_maintenance: it can count and no more. */
export async function knowledgeStats(db: Pick<Tx, "query">): Promise<{ kind: string; value: number }[]> {
  return rows<{ kind: string; value: number }>(await db.query(
    `SELECT 'drafts_waiting' AS kind, count(*)::int AS value FROM app.knowledge_version WHERE state = 'draft'
     UNION ALL SELECT 'draft_oldest_seconds', coalesce(extract(epoch FROM now() - min(created_at)), 0)::int
       FROM app.knowledge_version WHERE state = 'draft'
     UNION ALL SELECT 'expiring', count(*)::int FROM app.knowledge_version
       WHERE state = 'published' AND replaced_from IS NULL AND effective_until > now() AND effective_until <= now() + interval '30 days'
     UNION ALL SELECT 'expired', count(*)::int FROM app.knowledge_version
       WHERE state = 'published' AND replaced_from IS NULL AND effective_until <= now()
     UNION ALL SELECT 'review_overdue', count(*)::int FROM (
       SELECT DISTINCT ON (tenant_id, document_id) review_by FROM app.knowledge_review ORDER BY tenant_id, document_id, seq DESC
     ) latest WHERE review_by < current_date
     UNION ALL SELECT 'searches_last_day', count(*)::int FROM app.knowledge_retrieval WHERE created_at > now() - interval '1 day'
     UNION ALL SELECT 'searches_empty_last_day', count(*)::int FROM app.knowledge_retrieval
       WHERE created_at > now() - interval '1 day' AND passages = '[]'::jsonb`));
}
