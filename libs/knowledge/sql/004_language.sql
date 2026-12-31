-- migration: 004_language
-- domain: BC-06 knowledge
-- purpose: a workspace may name the languages of its knowledge; search then also matches word stems with PostgreSQL's built-in configurations for them
-- compatibility: expand
-- recovery: reversible: drop the triggers, the column search_lang and languages, the table and the functions; restore the trigger 'guard' to BEFORE INSERT OR UPDATE OR DELETE
-- tenant-impact: high
-- security-review: one new tenant table under forced row security; a passage's words still cannot be changed; independent review pending
-- index-lock-ack: adding the generated column rewrites app.knowledge_passage and the index is built while writes wait
-- Requires knowledge 003. No language is chosen by this migration: without a setting, search is as before.

BEGIN;

CREATE TABLE app.knowledge_language (
  tenant_id  uuid        PRIMARY KEY REFERENCES platform.tenant (id),
  languages  regconfig[] NOT NULL DEFAULT '{}' CHECK (cardinality(languages) <= 5),
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION app.knowledge_stems(p_languages regconfig[], p_text text) RETURNS tsvector LANGUAGE plpgsql IMMUTABLE
SET search_path = pg_catalog
AS $$
DECLARE
  l   regconfig;
  out tsvector := ''::tsvector;
BEGIN
  FOREACH l IN ARRAY p_languages LOOP
    out := out || to_tsvector(l, p_text);
  END LOOP;
  RETURN out;
END
$$;

-- The query for one word of a question: as written, or as any of the languages stems it. NULL for a word that one of the
-- languages treats as too common to search for.
CREATE FUNCTION app.knowledge_word_query(p_word text, p_languages regconfig[], p_prefix boolean) RETURNS tsquery
LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog
AS $$
DECLARE
  l    regconfig;
  stem tsquery;
  out  tsquery;
BEGIN
  IF p_prefix THEN
    out := to_tsquery('simple', p_word || ':*');
  ELSE
    out := plainto_tsquery('simple', p_word);
  END IF;
  IF numnode(out) = 0 THEN
    RETURN NULL;
  END IF;
  FOREACH l IN ARRAY p_languages LOOP
    stem := plainto_tsquery(l, p_word);
    IF numnode(stem) = 0 THEN
      RETURN NULL;
    END IF;
    out := out || stem;
  END LOOP;
  RETURN out;
END
$$;

ALTER TABLE app.knowledge_passage ADD COLUMN languages regconfig[] NOT NULL DEFAULT '{}';
ALTER TABLE app.knowledge_passage ADD COLUMN search_lang tsvector
  GENERATED ALWAYS AS (app.knowledge_stems(languages, heading || ' ' || body)) STORED;
CREATE INDEX knowledge_passage_search_lang ON app.knowledge_passage USING gin (search_lang);

-- A passage's words are still never changed; only which languages it is indexed for.
DROP TRIGGER guard ON app.knowledge_passage;
CREATE TRIGGER guard BEFORE INSERT OR DELETE OR UPDATE OF tenant_id, id, version_id, ordinal, heading, start_at, end_at, body
  ON app.knowledge_passage FOR EACH ROW EXECUTE FUNCTION app.knowledge_passage_guard();

CREATE FUNCTION app.knowledge_passage_language() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  -- always the workspace's setting, whatever the statement says
  NEW.languages := coalesce((SELECT s.languages FROM app.knowledge_language s WHERE s.tenant_id = NEW.tenant_id), '{}');
  RETURN NEW;
END
$$;
CREATE TRIGGER language BEFORE INSERT OR UPDATE OF languages ON app.knowledge_passage
  FOR EACH ROW EXECUTE FUNCTION app.knowledge_passage_language();

CREATE FUNCTION app.knowledge_language_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'knowledge: languages are emptied, not removed' USING ERRCODE = '55000';
  END IF;
  NEW.updated_by := app.knowledge_person('knowledge.publish');
  NEW.updated_at := now();
  IF EXISTS (SELECT 1 FROM unnest(NEW.languages) AS l (oid)
             LEFT JOIN pg_ts_config c ON c.oid = l.oid AND c.cfgnamespace = 'pg_catalog'::regnamespace
             WHERE c.oid IS NULL) THEN
    RAISE EXCEPTION 'knowledge: only a built-in text search configuration may be named' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.knowledge_language
  FOR EACH ROW EXECUTE FUNCTION app.knowledge_language_guard();

CREATE FUNCTION app.knowledge_language_apply() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE app.knowledge_passage SET languages = NEW.languages WHERE tenant_id = NEW.tenant_id;
  RETURN NULL;
END
$$;
CREATE TRIGGER apply AFTER INSERT OR UPDATE ON app.knowledge_language
  FOR EACH ROW EXECUTE FUNCTION app.knowledge_language_apply();

ALTER TABLE app.knowledge_language ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.knowledge_language FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.knowledge_language TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY reindexed ON app.knowledge_passage FOR UPDATE TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
REVOKE ALL ON app.knowledge_language FROM PUBLIC;
GRANT SELECT, INSERT (tenant_id, languages), UPDATE (languages) ON app.knowledge_language TO mr_app;
GRANT UPDATE (languages) ON app.knowledge_passage TO mr_app;

COMMIT;
