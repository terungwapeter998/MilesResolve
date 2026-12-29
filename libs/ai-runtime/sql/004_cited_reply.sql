-- migration: 004_cited_reply
-- domain: BC-07 ai-runtime
-- purpose: a reply drafted from published knowledge: the task, its switch, what the background worker may read, and no
--   storing or approving of a draft whose cited document is no longer published
-- compatibility: expand
-- recovery: forward-only: once such tasks exist the old checks cannot return; turn automatic_cited_reply off and drop the
--   system_reads policies to stop the worker reading knowledge
-- tenant-impact: high
-- security-review: the worker's read access was approved by the owner 2026-12-29; independent review pending
-- dynamic-sql-reviewed: none
-- Requires ai-runtime 003 and knowledge 002. Applied as a superuser.

BEGIN;

ALTER TABLE ai.prompt DROP CONSTRAINT prompt_task_check;
ALTER TABLE ai.prompt ADD CONSTRAINT prompt_task_check CHECK (task IN ('triage', 'reply_draft', 'interpret', 'cited_reply'));
ALTER TABLE app.ai_task DROP CONSTRAINT ai_task_task_check;
ALTER TABLE app.ai_task ADD CONSTRAINT ai_task_task_check CHECK (task IN ('triage', 'reply_draft', 'interpret', 'cited_reply'));
ALTER TABLE app.ai_proposal DROP CONSTRAINT ai_proposal_kind_check;
ALTER TABLE app.ai_proposal ADD CONSTRAINT ai_proposal_kind_check CHECK (kind IN ('triage', 'reply_draft', 'cited_reply'));

ALTER TABLE app.ai_policy ADD COLUMN automatic_cited_reply boolean NOT NULL DEFAULT false;

-- The system (a tenant token with no person) may read the text of what is published, in force and approved for customers.
-- Passages follow their version. "In force" is judged from the document and source rows, so it sees those too, but only the
-- ones that lead to such a version. A policy on documents cannot itself read versions (their policy reads documents), so a
-- role that only looks, and only inside the token's tenant, answers that one question.
CREATE ROLE mr_citable NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
GRANT USAGE ON SCHEMA app, app_verify TO mr_citable;
GRANT EXECUTE ON FUNCTION app.current_tenant(), app_verify.verify_tenant(text), app_verify.verify_active_tenant(text) TO mr_citable;
GRANT SELECT (tenant_id, document_id, audience, state, effective_from, effective_until, replaced_from)
  ON app.knowledge_version TO mr_citable;
CREATE POLICY citable_lookup ON app.knowledge_version FOR SELECT TO mr_citable USING (tenant_id = app.current_tenant());

CREATE SCHEMA knowledge_guard AUTHORIZATION mr_citable;
GRANT USAGE ON SCHEMA knowledge_guard TO mr_app;
SET ROLE mr_citable;

CREATE FUNCTION knowledge_guard.has_citable(p_document uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM app.knowledge_version v
    WHERE v.document_id = p_document AND v.audience = 'customer' AND v.state = 'published' AND v.effective_from <= now()
      AND (v.replaced_from IS NULL OR v.replaced_from > now()) AND (v.effective_until IS NULL OR v.effective_until > now()))
$$;
REVOKE ALL ON FUNCTION knowledge_guard.has_citable(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION knowledge_guard.has_citable(uuid) TO mr_app;
RESET ROLE;

CREATE POLICY system_reads ON app.knowledge_document FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND app.current_principal() IS NULL AND knowledge_guard.has_citable(id));
CREATE POLICY system_reads ON app.knowledge_source FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND app.current_principal() IS NULL AND state = 'active'
         AND EXISTS (SELECT 1 FROM app.knowledge_document d WHERE d.tenant_id = knowledge_source.tenant_id AND d.source_id = knowledge_source.id));
CREATE POLICY system_reads ON app.knowledge_version FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND app.current_principal() IS NULL AND audience = 'customer'
         AND app.knowledge_is_current(knowledge_version));

CREATE FUNCTION app.ai_proposal_cites_published() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.kind = 'cited_reply' AND (TG_OP = 'INSERT' OR (NEW.state = 'approved' AND OLD.state = 'pending'))
     AND EXISTS (SELECT 1 FROM jsonb_array_elements(NEW.payload -> 'citations') c
                 WHERE NOT EXISTS (SELECT 1 FROM app.knowledge_version v
                                   WHERE v.tenant_id = NEW.tenant_id AND v.id = (c ->> 'versionId')::uuid
                                     AND v.audience = 'customer' AND app.knowledge_is_current(v))) THEN
    RAISE EXCEPTION 'citation: a cited document is no longer published' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
-- named to run after the table's own guard, which decides who may write at all
CREATE TRIGGER sources_published BEFORE INSERT OR UPDATE ON app.ai_proposal
  FOR EACH ROW EXECUTE FUNCTION app.ai_proposal_cites_published();

COMMIT;
