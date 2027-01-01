-- migration: 013_translate
-- domain: ai-runtime (BC-07)
-- purpose: Phase 24. Translating a received message for staff, or staff's draft for a customer, through the gateway like any
--   other model task: policy, routing, redaction, budget and evaluation all apply. Nothing is sent by this.
-- compatibility: expand
-- recovery: forward-only: retire the translate route to stop it
-- tenant-impact: medium
-- security-review: not yet reviewed
-- dynamic-sql-reviewed: policies for the two tables of this file, names fixed in the statement
-- index-lock-ack: new tables; the replaced check constraints validate existing rows that already satisfy them
-- Requires ai-runtime 012. Applied as a superuser.

BEGIN;

ALTER TABLE ai.prompt DROP CONSTRAINT prompt_task_check;
ALTER TABLE ai.prompt ADD CONSTRAINT prompt_task_check CHECK (task IN ('triage', 'reply_draft', 'interpret', 'cited_reply',
  'agent_plan', 'agent_compose', 'conversation_summary', 'translate'));
ALTER TABLE app.ai_task DROP CONSTRAINT ai_task_task_check;
ALTER TABLE app.ai_task ADD CONSTRAINT ai_task_task_check CHECK (task IN ('triage', 'reply_draft', 'interpret', 'cited_reply',
  'agent_reply', 'conversation_summary', 'translate'));

GRANT REFERENCES ON app.ai_task TO mr_owner;
SET ROLE mr_owner;

CREATE TABLE app.ai_translation_request (
  tenant_id       uuid NOT NULL,
  task_id         uuid NOT NULL,
  receipt_id      uuid NOT NULL,
  target_language text NOT NULL CHECK (target_language ~ '^[a-z]{2,3}$'),
  source_text     text CHECK (length(source_text) BETWEEN 1 AND 4000), -- NULL: translate the message itself
  PRIMARY KEY (tenant_id, task_id),
  FOREIGN KEY (tenant_id, task_id) REFERENCES app.ai_task (tenant_id, id)
);
CREATE TABLE app.ai_translation (
  tenant_id       uuid        NOT NULL,
  task_id         uuid        NOT NULL,
  receipt_id      uuid        NOT NULL,
  target_language text        NOT NULL,
  from_draft      boolean     NOT NULL,
  source_language text        NOT NULL CHECK (source_language ~ '^[a-z]{2,3}$'), -- as the model judged it
  translation     text        NOT NULL CHECK (length(translation) BETWEEN 1 AND 6000),
  model           text        NOT NULL,
  prompt_version  integer     NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, task_id),
  FOREIGN KEY (tenant_id, task_id) REFERENCES app.ai_task (tenant_id, id)
);
CREATE INDEX ai_translation_receipt ON app.ai_translation (tenant_id, receipt_id, created_at);
CREATE INDEX ai_translation_request_receipt ON app.ai_translation_request (tenant_id, receipt_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_translation_request', 'ai_translation'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
END
$$;

CREATE FUNCTION app.ai_translation_request_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a translation is asked for by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('ai.use');
  IF NOT EXISTS (SELECT 1 FROM app.ai_task t WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.task_id AND t.task = 'translate'
                   AND t.receipt_id = NEW.receipt_id AND t.status = 'queued') THEN
    RAISE EXCEPTION 'translation: not a queued translation' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT ON app.ai_translation_request FOR EACH ROW EXECUTE FUNCTION app.ai_translation_request_guard();

CREATE FUNCTION app.ai_translation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF app.current_principal() IS NOT NULL THEN
    RAISE EXCEPTION 'authorization denied: a translation is written by the system' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('receipt_erasure:' || NEW.tenant_id::text || ':' || NEW.receipt_id::text, 0));
  IF EXISTS (SELECT 1 FROM app.inbound_receipt r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.receipt_id AND NOT r.has_body) THEN
    RAISE EXCEPTION 'receipt: content is erased' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT ON app.ai_translation FOR EACH ROW EXECUTE FUNCTION app.ai_translation_guard();

GRANT SELECT, INSERT, DELETE ON app.ai_translation_request, app.ai_translation TO mr_app;

CREATE FUNCTION app.ai_translation_erased_with_content() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = pg_catalog AS $$
BEGIN
  DELETE FROM app.ai_translation WHERE tenant_id = OLD.tenant_id AND receipt_id = OLD.id;
  DELETE FROM app.ai_translation_request WHERE tenant_id = OLD.tenant_id AND receipt_id = OLD.id;
  RETURN NULL;
END
$$;

RESET ROLE;

-- content is erased by the retention and operator roles
CREATE POLICY erasure ON app.ai_translation TO mr_maintenance, mr_platform USING (true);
CREATE POLICY erasure ON app.ai_translation_request TO mr_maintenance, mr_platform USING (true);
GRANT SELECT (tenant_id, receipt_id), DELETE ON app.ai_translation, app.ai_translation_request TO mr_maintenance, mr_platform;
CREATE TRIGGER ai_translation_erased AFTER UPDATE OF body ON app.inbound_receipt
  FOR EACH ROW WHEN (OLD.body IS NOT NULL AND NEW.body IS NULL) EXECUTE FUNCTION app.ai_translation_erased_with_content();

COMMIT;
