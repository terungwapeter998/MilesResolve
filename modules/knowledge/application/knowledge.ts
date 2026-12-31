// Commands and search over governed knowledge, inside the caller's transaction. The database decides who may do what and
// what may be served; this adds the passages, the announcements and the evidence of each search.
import { createHash, randomUUID } from "node:crypto";
import { publish } from "../../../libs/events/src/publish.ts";
import { conflicts, type Conflict } from "../domain/conflicts.ts";
import { passages } from "../domain/passages.ts";

interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;
const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const one = async <T>(tx: Tx, missing: string, text: string, params: unknown[]) => {
  const [row] = rows<T>(await tx.query(text, params));
  if (!row) throw new Error(`no such ${missing}`);
  return row;
};

export const STRATEGY = "lexical-simple-v1";
export type Purpose = "support" | "customer_reply";
export const CATEGORIES = ["policy", "procedure", "product", "faq", "other"] as const;
export type Category = (typeof CATEGORIES)[number];

export const registerSource = async (tx: Tx, label: string) => (await one<{ id: string }>(tx, "source",
  "INSERT INTO app.knowledge_source (tenant_id, label, owner) VALUES (app.current_tenant(), $1, app.current_principal()) RETURNING id",
  [label])).id;

// Asked first, so someone who may not see the row is told why rather than "no such".
const mayPublish = (tx: Tx) => tx.query("SELECT app.require('knowledge.publish')");
const mayWrite = (tx: Tx) => tx.query("SELECT app.require('knowledge.write')");

export async function revokeSource(tx: Tx, sourceId: string, reason: string): Promise<void> {
  await mayPublish(tx);
  await one(tx, "source", "UPDATE app.knowledge_source SET state = 'revoked', reason = $2 WHERE id = $1 RETURNING id", [sourceId, reason]);
}

export async function createDocument(tx: Tx, sourceId: string, title: string, category: Category = "other"): Promise<string> {
  await mayWrite(tx);
  return (await one<{ id: string }>(tx, "source",
    `INSERT INTO app.knowledge_document (tenant_id, source_id, title, category)
     SELECT tenant_id, id, $2, $3 FROM app.knowledge_source WHERE id = $1 RETURNING id`, [sourceId, title, category])).id;
}

export interface SourceRow { id: string; label: string; state: "active" | "revoked" }
export interface VersionRow {
  id: string; number: number; audience: "internal" | "customer"; state: "draft" | "published" | "withdrawn" | "rejected";
  effectiveFrom: string; effectiveUntil: string | null; current: boolean; mine: boolean; purged: boolean;
}
export interface DocumentRow { id: string; title: string; category: Category; sourceId: string; sourceLabel: string; versions: VersionRow[] }

export const LIBRARY_PAGE = 200;

/** Sources and one page of documents with their versions, newest documents first. A reader sees only what may be served. */
export async function library(tx: Tx, page = 0): Promise<{ sources: SourceRow[]; documents: DocumentRow[]; more: boolean }> {
  await tx.query("SELECT app.require('knowledge.read')");
  const sources = rows<SourceRow>(await tx.query("SELECT id, label, state FROM app.knowledge_source ORDER BY label"));
  const documents = rows<DocumentRow>(await tx.query(
    `SELECT d.id, d.title, d.category, s.id AS "sourceId", s.label AS "sourceLabel",
            coalesce(json_agg(json_build_object('id', v.id, 'number', v.number, 'audience', v.audience, 'state', v.state,
              'effectiveFrom', v.effective_from, 'effectiveUntil', v.effective_until, 'current', app.knowledge_is_current(v),
              'mine', v.submitted_by = app.current_principal(), 'purged', v.content IS NULL) ORDER BY v.number DESC)
              FILTER (WHERE v.id IS NOT NULL), '[]') AS versions
     FROM app.knowledge_document d
     JOIN app.knowledge_source s ON s.tenant_id = d.tenant_id AND s.id = d.source_id
     LEFT JOIN app.knowledge_version v ON v.tenant_id = d.tenant_id AND v.document_id = d.id
     GROUP BY d.tenant_id, d.id, s.tenant_id, s.id ORDER BY d.created_at DESC, d.id LIMIT $1 OFFSET $2`,
    [LIBRARY_PAGE + 1, page * LIBRARY_PAGE])); // one extra row says whether there is another page
  return { sources, documents: documents.slice(0, LIBRARY_PAGE), more: documents.length > LIBRARY_PAGE };
}

export async function versionText(tx: Tx, versionId: string): Promise<{ title: string; number: number; content: string | null }> {
  await tx.query("SELECT app.require('knowledge.read')");
  return one<{ title: string; number: number; content: string | null }>(tx, "version",
    `SELECT d.title, v.number, v.content FROM app.knowledge_version v
     JOIN app.knowledge_document d ON d.tenant_id = v.tenant_id AND d.id = v.document_id WHERE v.id = $1`, [versionId]);
}

export interface Submission { content: string; audience: "internal" | "customer"; effectiveFrom: Date; effectiveUntil?: Date | null }

export async function submitVersion(tx: Tx, documentId: string, input: Submission): Promise<string> {
  await mayWrite(tx);
  const id = (await one<{ id: string }>(tx, "document",
    `INSERT INTO app.knowledge_version (tenant_id, document_id, number, audience, content, content_sha256, effective_from, effective_until, submitted_by)
     SELECT tenant_id, id, 0, $2, $3, '', $4, $5, app.current_principal() FROM app.knowledge_document WHERE id = $1 RETURNING id`,
    [documentId, input.audience, input.content, input.effectiveFrom, input.effectiveUntil ?? null])).id;
  for (const [ordinal, p] of passages(input.content).entries()) {
    await tx.query(
      `INSERT INTO app.knowledge_passage (tenant_id, version_id, ordinal, heading, start_at, end_at, body)
       VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6)`, [id, ordinal, p.heading.slice(0, 500), p.start, p.end, p.text]);
  }
  return id;
}

async function decide(tx: Tx, versionId: string, state: string, reason: string | null) {
  await mayPublish(tx);
  return one<{ documentId: string }>(tx, "version",
    `UPDATE app.knowledge_version SET state = $2, reason = $3 WHERE id = $1 RETURNING document_id AS "documentId"`,
    [versionId, state, reason]);
}

async function announce(tx: Tx, type: "knowledge.published" | "knowledge.withdrawn", versionId: string, documentId: string) {
  await publish(tx, { type, version: 1, aggregateType: "knowledge_version", aggregateId: versionId,
    aggregateVersion: type === "knowledge.published" ? 1 : 2, correlationId: randomUUID(), data: { documentId, versionId } });
}

export async function publishVersion(tx: Tx, versionId: string): Promise<void> {
  const { documentId } = await decide(tx, versionId, "published", null);
  await announce(tx, "knowledge.published", versionId, documentId);
}

export async function withdrawVersion(tx: Tx, versionId: string, reason: string): Promise<void> {
  const { documentId } = await decide(tx, versionId, "withdrawn", reason);
  await announce(tx, "knowledge.withdrawn", versionId, documentId);
}

export async function rejectVersion(tx: Tx, versionId: string, reason: string): Promise<void> {
  await decide(tx, versionId, "rejected", reason);
}

/** Destroys the text of a withdrawn or rejected version. Its record and digest stay. */
export async function purgeVersion(tx: Tx, versionId: string): Promise<void> {
  await mayPublish(tx);
  await one(tx, "version", "UPDATE app.knowledge_version SET content = NULL WHERE id = $1 RETURNING id", [versionId]);
}

export interface Hit {
  passageId: string; versionId: string; documentId: string; number: number; title: string; sourceId: string; sourceLabel: string;
  category: Category; audience: string; effectiveFrom: Date; effectiveUntil: Date | null; heading: string; start: number; end: number; text: string;
  digest: string; matched: number; rank: number;
}

/**
 * Passages that hold at least half of the question's words, most words first. A request for a customer reply sees only
 * knowledge approved for customers. Records what was returned.
 */
export async function search(tx: Tx, input: { query: string; purpose: Purpose; category?: Category; limit?: number }):
  Promise<{ retrievalId: string; results: Hit[]; conflicts: Conflict[] }> {
  await tx.query("SELECT app.require('knowledge.read')");
  const query = input.query.slice(0, 500);
  const found = rows<Omit<Hit, "digest">>(await tx.query(
    `WITH lang AS (SELECT coalesce((SELECT languages FROM app.knowledge_language), '{}') AS l),
          words AS (SELECT DISTINCT app.knowledge_word_query(w, lang.l, false) AS q
                    FROM lang, unnest(tsvector_to_array(to_tsvector('simple', $1))) AS w),
          asked AS (SELECT count(*)::int AS n, string_agg(q::text, ' | ')::tsquery AS any FROM words WHERE q IS NOT NULL)
     SELECT p.id AS "passageId", v.id AS "versionId", d.id AS "documentId", v.number, d.title, d.category, s.id AS "sourceId",
            s.label AS "sourceLabel", v.audience, v.effective_from AS "effectiveFrom", v.effective_until AS "effectiveUntil",
            p.heading, p.start_at AS start, p.end_at AS "end", p.body AS text, m.matched, ts_rank_cd(p.search || p.search_lang, a.any) AS rank
     FROM asked a
     JOIN app.knowledge_passage p ON p.search @@ a.any OR p.search_lang @@ a.any
     JOIN app.knowledge_version v ON v.tenant_id = p.tenant_id AND v.id = p.version_id
     JOIN app.knowledge_document d ON d.tenant_id = v.tenant_id AND d.id = v.document_id
     JOIN app.knowledge_source s ON s.tenant_id = d.tenant_id AND s.id = d.source_id
     CROSS JOIN LATERAL (SELECT count(*)::int AS matched FROM words w WHERE p.search @@ w.q OR p.search_lang @@ w.q) m
     WHERE app.knowledge_is_current(v) AND ($2 = 'support' OR v.audience = 'customer') AND m.matched >= (a.n + 1) / 2
       AND ($4::text IS NULL OR d.category = $4)
     ORDER BY m.matched DESC, rank DESC, d.id, p.ordinal
     LIMIT $3`, [query, input.purpose, Math.min(Math.max(input.limit ?? 5, 1), 20), input.category ?? null]));
  const results = found.map((h) => ({ ...h, digest: sha256(h.text) }));
  const id = randomUUID();
  await tx.query(
    `INSERT INTO app.knowledge_retrieval (tenant_id, id, principal, purpose, strategy, query_sha256, passages)
     VALUES (app.current_tenant(), $1, app.current_principal(), $2, $3, $4, $5)`,
    [id, input.purpose, STRATEGY, sha256(query),
      JSON.stringify(results.map((h) => ({ versionId: h.versionId, passageId: h.passageId, digest: h.digest })))]);
  return { retrievalId: id, results, conflicts: conflicts(results) };
}

export interface Citable { passageId: string; versionId: string; documentId: string; title: string; number: number; text: string; digest: string }

/**
 * Passages to draft a reply to a customer from: published, in force, approved for customers, and sharing at least two words
 * with the message (by the start of the word, so a plural or past form still counts). For the background worker, which has no
 * person: the database limits what it can see at all. Nothing is recorded here; the draft records what it cites.
 */
export async function citable(tx: Tx, message: string): Promise<Citable[]> {
  const found = rows<Omit<Citable, "digest">>(await tx.query(
    `WITH lang AS (SELECT coalesce((SELECT languages FROM app.knowledge_language), '{}') AS l),
          words AS (SELECT app.knowledge_word_query(w, lang.l, true) AS q
                    FROM lang, unnest(tsvector_to_array(to_tsvector('simple', $1))) AS w
                    WHERE length(w) >= 4 AND w ~ '^[[:alnum:]]+$' LIMIT 50),
          asked AS (SELECT count(*)::int AS n, string_agg(q::text, ' | ')::tsquery AS any FROM words WHERE q IS NOT NULL)
     SELECT p.id AS "passageId", v.id AS "versionId", d.id AS "documentId", d.title, v.number, p.body AS text
     FROM asked a
     JOIN app.knowledge_passage p ON p.search @@ a.any OR p.search_lang @@ a.any
     JOIN app.knowledge_version v ON v.tenant_id = p.tenant_id AND v.id = p.version_id
     JOIN app.knowledge_document d ON d.tenant_id = v.tenant_id AND d.id = v.document_id
     CROSS JOIN LATERAL (SELECT count(*)::int AS matched FROM words w WHERE p.search @@ w.q OR p.search_lang @@ w.q) m
     WHERE app.knowledge_is_current(v) AND v.audience = 'customer' AND m.matched >= least(2, a.n)
     ORDER BY m.matched DESC, ts_rank_cd(p.search || p.search_lang, a.any) DESC, d.id, p.ordinal
     LIMIT 5`, [message.slice(0, 4000)]));
  return found.map((h) => ({ ...h, digest: sha256(h.text) }));
}
