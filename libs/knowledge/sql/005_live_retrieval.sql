-- migration: 005_live_retrieval
-- domain: knowledge
-- purpose: passage search for a live call, where no person is signed in: only documents the caller of this function names,
--   only what is published to customers now. Same matching as the person's search.
-- compatibility: expand
-- recovery: reversible: drop app.knowledge_live_search
-- tenant-impact: medium
-- security-review: not yet reviewed
-- Requires knowledge 004. Applied as a superuser. One transaction.

BEGIN;

-- Called only from another module's own SECURITY DEFINER function, which has established the workspace and chosen the
-- documents: granted to no role.
CREATE FUNCTION app.knowledge_live_search(p_tenant uuid, p_documents uuid[], p_query text)
RETURNS TABLE (passage_id uuid, version_id uuid, title text, body text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  WITH lang AS (SELECT coalesce((SELECT k.languages FROM app.knowledge_language k WHERE k.tenant_id = p_tenant), '{}') AS l),
       words AS (SELECT DISTINCT app.knowledge_word_query(w, lang.l, false) AS q
                 FROM lang, unnest(tsvector_to_array(to_tsvector('simple', left(p_query, 500)))) AS w),
       asked AS (SELECT count(*)::int AS n, string_agg(q::text, ' | ')::tsquery AS any FROM words WHERE q IS NOT NULL)
  SELECT p.id, v.id, d.title, left(p.body, 1500)
  FROM asked a
  JOIN app.knowledge_passage p ON p.tenant_id = p_tenant AND (p.search @@ a.any OR p.search_lang @@ a.any)
  JOIN app.knowledge_version v ON v.tenant_id = p.tenant_id AND v.id = p.version_id
  JOIN app.knowledge_document d ON d.tenant_id = v.tenant_id AND d.id = v.document_id
  CROSS JOIN LATERAL (SELECT count(*)::int AS matched FROM words w WHERE p.search @@ w.q OR p.search_lang @@ w.q) m
  WHERE d.id = ANY (p_documents) AND v.audience = 'customer' AND app.knowledge_is_current(v) AND m.matched >= (a.n + 1) / 3
  ORDER BY m.matched DESC, ts_rank_cd(p.search || p.search_lang, a.any) DESC, d.id, p.ordinal
  LIMIT 4
$$;
REVOKE ALL ON FUNCTION app.knowledge_live_search(uuid, uuid[], text) FROM PUBLIC;

COMMIT;
