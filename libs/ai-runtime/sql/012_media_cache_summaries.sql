-- migration: 012_media_cache_summaries
-- domain: BC-07 ai-runtime
-- purpose: three workspace options, each off by default: image and audio input, a response cache, and model-written
--   conversation summaries with the messages each point rests on
-- compatibility: expand
-- recovery: reversible: drop the triggers, functions, tables and columns added here and restore the three check constraints
-- tenant-impact: high
-- security-review: cached answers and summaries are derived from customer content; both are removed with the message;
--   independent review pending
-- dynamic-sql-reviewed: row security for three new tables, names fixed in the statement
-- Requires ai-runtime 011 and agent-runtime 003. Applied as a superuser.

BEGIN;

ALTER TABLE app.ai_policy ADD COLUMN media_input boolean NOT NULL DEFAULT false;
ALTER TABLE app.ai_policy ADD COLUMN response_cache boolean NOT NULL DEFAULT false;
ALTER TABLE app.ai_policy ADD COLUMN conversation_summaries boolean NOT NULL DEFAULT false;

ALTER TABLE ai.model DROP CONSTRAINT model_capabilities_check;
ALTER TABLE ai.model ADD CONSTRAINT model_capabilities_check
  CHECK (capabilities <@ ARRAY['text', 'structured_output', 'tools', 'image_input', 'audio_input']);

ALTER TABLE ai.prompt DROP CONSTRAINT prompt_task_check;
ALTER TABLE ai.prompt ADD CONSTRAINT prompt_task_check
  CHECK (task IN ('triage', 'reply_draft', 'interpret', 'cited_reply', 'agent_plan', 'agent_compose', 'conversation_summary'));
ALTER TABLE app.ai_task DROP CONSTRAINT ai_task_task_check;
ALTER TABLE app.ai_task ADD CONSTRAINT ai_task_task_check
  CHECK (task IN ('triage', 'reply_draft', 'interpret', 'cited_reply', 'agent_reply', 'conversation_summary'));

-- ---- images and audio: checked again at the request, beside the existing guard ------------------------------------------------
CREATE FUNCTION app.ai_attempt_media() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  r jsonb;
BEGIN
  SELECT t.routing INTO r FROM app.ai_task t WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.task_id;
  IF r -> 'media' IS NULL THEN
    RETURN NEW;
  END IF;
  -- Nothing can be redacted from a picture or a recording, so it is always the most sensitive kind of data.
  IF r ->> 'classification' IS DISTINCT FROM 'sensitive'
     OR NOT coalesce((SELECT p.media_input FROM app.ai_policy p WHERE p.tenant_id = NEW.tenant_id), false)
     OR NOT EXISTS (SELECT 1 FROM ai.model m WHERE m.id = NEW.model
                    AND m.capabilities @> ARRAY(SELECT jsonb_array_elements_text(r -> 'media'))) THEN
    RAISE EXCEPTION 'model_not_allowed' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER media_check BEFORE INSERT ON app.ai_attempt FOR EACH ROW EXECUTE FUNCTION app.ai_attempt_media();

-- ---- response cache: one workspace's own, never shared --------------------------------------------------------------------
CREATE TABLE app.ai_response_cache (
  tenant_id      uuid        NOT NULL REFERENCES platform.tenant (id),
  task           text        NOT NULL,
  model          text        NOT NULL,
  prompt_version integer     NOT NULL,
  input_sha256   text        NOT NULL CHECK (input_sha256 ~ '^[0-9a-f]{64}$'),
  receipt_id     uuid        NOT NULL, -- the message it was made for; erasing that message removes it
  answer         text        NOT NULL CHECK (octet_length(answer) <= 32000),
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, task, model, prompt_version, input_sha256)
);
-- index-lock-ack: new table, nothing to block
CREATE INDEX ai_response_cache_receipt ON app.ai_response_cache (tenant_id, receipt_id);

CREATE FUNCTION app.ai_response_cache_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF app.current_principal() IS NOT NULL THEN
    RAISE EXCEPTION 'authorization denied: an answer is kept by the system' USING ERRCODE = '42501';
  END IF;
  -- Skipped, not refused: switched off a moment ago must not undo the work it came with.
  IF NOT coalesce((SELECT p.response_cache FROM app.ai_policy p WHERE p.tenant_id = NEW.tenant_id), false) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT ON app.ai_response_cache FOR EACH ROW EXECUTE FUNCTION app.ai_response_cache_guard();
CREATE TRIGGER with_content BEFORE INSERT ON app.ai_response_cache FOR EACH ROW EXECUTE FUNCTION app.require_content();

CREATE FUNCTION app.ai_response_cache_switched_off() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  DELETE FROM app.ai_response_cache WHERE tenant_id = NEW.tenant_id;
  RETURN NULL;
END
$$;
CREATE TRIGGER response_cache_off AFTER UPDATE OF response_cache ON app.ai_policy
  FOR EACH ROW WHEN (OLD.response_cache AND NOT NEW.response_cache) EXECUTE FUNCTION app.ai_response_cache_switched_off();

-- ---- conversation summaries -------------------------------------------------------------------------------------------------
-- The messages a summary was asked for, fixed when a person asks: M1 is position 1.
CREATE TABLE app.ai_summary_source (
  tenant_id  uuid     NOT NULL,
  task_id    uuid     NOT NULL,
  receipt_id uuid     NOT NULL,
  position   smallint NOT NULL CHECK (position BETWEEN 1 AND 100),
  PRIMARY KEY (tenant_id, task_id, receipt_id),
  UNIQUE (tenant_id, task_id, position),
  FOREIGN KEY (tenant_id, task_id) REFERENCES app.ai_task (tenant_id, id)
);
-- index-lock-ack: new table, nothing to block
CREATE INDEX ai_summary_source_receipt ON app.ai_summary_source (tenant_id, receipt_id);

CREATE TABLE app.ai_summary (
  tenant_id       uuid        NOT NULL,
  task_id         uuid        NOT NULL,
  conversation_id uuid        NOT NULL, -- the first message of the conversation
  points          jsonb       NOT NULL CHECK (octet_length(points::text) <= 32000),
  model           text        NOT NULL REFERENCES ai.model (id),
  prompt_version  integer     NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, task_id),
  FOREIGN KEY (tenant_id, task_id) REFERENCES app.ai_task (tenant_id, id)
);
-- index-lock-ack: new table, nothing to block
CREATE INDEX ai_summary_conversation ON app.ai_summary (tenant_id, conversation_id, created_at);

CREATE FUNCTION app.ai_summary_source_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a summary is asked for by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('ai.use');
  IF NOT coalesce((SELECT p.conversation_summaries FROM app.ai_policy p WHERE p.tenant_id = NEW.tenant_id), false) THEN
    RAISE EXCEPTION 'summaries_off' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.ai_task t WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.task_id
                 AND t.task = 'conversation_summary' AND t.status = 'queued') THEN
    RAISE EXCEPTION 'summary: not a queued summary' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT ON app.ai_summary_source FOR EACH ROW EXECUTE FUNCTION app.ai_summary_source_guard();
CREATE TRIGGER with_content BEFORE INSERT ON app.ai_summary_source FOR EACH ROW EXECUTE FUNCTION app.require_content();

CREATE FUNCTION app.ai_summary_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  s uuid;
BEGIN
  IF app.current_principal() IS NOT NULL THEN
    RAISE EXCEPTION 'authorization denied: a summary is written by the system' USING ERRCODE = '42501';
  END IF;
  -- The same per-message lock erasure takes, for every message the summary rests on.
  FOR s IN SELECT receipt_id FROM app.ai_summary_source WHERE tenant_id = NEW.tenant_id AND task_id = NEW.task_id ORDER BY receipt_id LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('receipt_erasure:' || NEW.tenant_id::text || ':' || s::text, 0));
  END LOOP;
  IF EXISTS (SELECT 1 FROM app.ai_summary_source x JOIN app.inbound_receipt r ON r.tenant_id = x.tenant_id AND r.id = x.receipt_id
             WHERE x.tenant_id = NEW.tenant_id AND x.task_id = NEW.task_id AND NOT r.has_body) THEN
    RAISE EXCEPTION 'receipt: content is erased' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT ON app.ai_summary FOR EACH ROW EXECUTE FUNCTION app.ai_summary_guard();

-- ---- erasure ----------------------------------------------------------------------------------------------------------------
CREATE FUNCTION app.ai_derived_erased_with_content() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('receipt_erasure:' || OLD.tenant_id::text || ':' || OLD.id::text, 0));
  DELETE FROM app.ai_response_cache WHERE tenant_id = OLD.tenant_id AND receipt_id = OLD.id;
  DELETE FROM app.ai_summary s WHERE s.tenant_id = OLD.tenant_id AND s.task_id IN
    (SELECT x.task_id FROM app.ai_summary_source x WHERE x.tenant_id = OLD.tenant_id AND x.receipt_id = OLD.id);
  RETURN NULL;
END
$$;
CREATE TRIGGER ai_derived_erased AFTER UPDATE OF body ON app.inbound_receipt
  FOR EACH ROW WHEN (OLD.body IS NOT NULL AND NEW.body IS NULL) EXECUTE FUNCTION app.ai_derived_erased_with_content();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ai_response_cache', 'ai_summary_source', 'ai_summary'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
END $$;
CREATE POLICY operator_erases ON app.ai_response_cache TO mr_platform USING (true) WITH CHECK (true);
CREATE POLICY retention_erases ON app.ai_response_cache TO mr_maintenance USING (true) WITH CHECK (true);
CREATE POLICY operator_erases ON app.ai_summary TO mr_platform USING (true) WITH CHECK (true);
CREATE POLICY retention_erases ON app.ai_summary TO mr_maintenance USING (true) WITH CHECK (true);
CREATE POLICY operator_erases ON app.ai_summary_source FOR SELECT TO mr_platform USING (true);
CREATE POLICY retention_erases ON app.ai_summary_source FOR SELECT TO mr_maintenance USING (true);

GRANT SELECT, INSERT, DELETE ON app.ai_response_cache TO mr_app; -- deleted when the workspace switches the cache off
GRANT SELECT, INSERT ON app.ai_summary_source, app.ai_summary TO mr_app;
GRANT SELECT (tenant_id, receipt_id), DELETE ON app.ai_response_cache TO mr_platform, mr_maintenance;
GRANT SELECT (tenant_id, task_id), DELETE ON app.ai_summary TO mr_platform, mr_maintenance;
GRANT SELECT (tenant_id, task_id, receipt_id) ON app.ai_summary_source TO mr_platform, mr_maintenance;

COMMIT;
