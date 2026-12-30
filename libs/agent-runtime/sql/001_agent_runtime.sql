-- migration: 001_agent_runtime
-- domain: agent-runtime
-- purpose: agent runs and their tool steps, the platform's tool off switch, and the agent task and prompt kinds
-- compatibility: expand
-- recovery: forward-only: once such tasks exist the old checks cannot return; block every tool in ai.tool_block to stop agents
-- tenant-impact: high
-- security-review: Phase 13 slice; independent review pending
-- dynamic-sql-reviewed: none
-- Requires ai-runtime 008. Applied as a superuser.

BEGIN;

ALTER TABLE ai.prompt DROP CONSTRAINT prompt_task_check;
ALTER TABLE ai.prompt ADD CONSTRAINT prompt_task_check
  CHECK (task IN ('triage', 'reply_draft', 'interpret', 'cited_reply', 'agent_plan', 'agent_compose'));
ALTER TABLE app.ai_task DROP CONSTRAINT ai_task_task_check;
ALTER TABLE app.ai_task ADD CONSTRAINT ai_task_task_check
  CHECK (task IN ('triage', 'reply_draft', 'interpret', 'cited_reply', 'agent_reply'));
ALTER TABLE app.ai_proposal DROP CONSTRAINT ai_proposal_kind_check;
ALTER TABLE app.ai_proposal ADD CONSTRAINT ai_proposal_kind_check
  CHECK (kind IN ('triage', 'reply_draft', 'cited_reply', 'agent_reply'));

-- Switching a tool off. No row means on. It is read before every use.
CREATE TABLE ai.tool_block (
  tool       text        PRIMARY KEY CHECK (tool ~ '^[a-z_.]{3,60}$'),
  blocked    boolean     NOT NULL,
  reason     text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  operator   uuid        NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER operator_write BEFORE INSERT OR UPDATE ON ai.tool_block FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON ai.tool_block FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_removed BEFORE DELETE ON ai.tool_block FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
GRANT SELECT ON ai.tool_block TO mr_app, mr_platform;
GRANT INSERT, UPDATE ON ai.tool_block TO mr_platform;

-- One run per task. No customer content is stored here.
CREATE TABLE app.agent_run (
  tenant_id        uuid        NOT NULL,
  task_id          uuid        NOT NULL,
  receipt_id       uuid        NOT NULL,
  requested_by     uuid        NOT NULL,
  state            text        NOT NULL DEFAULT 'received' CHECK (state IN
    ('received', 'planning', 'executing', 'composing', 'completed', 'handed_off', 'failed', 'cancelled', 'timed_out', 'requires_review')),
  reason           text        NOT NULL DEFAULT '' CHECK (reason ~ '^[a-z_]{0,40}$'),
  cancel_requested boolean     NOT NULL DEFAULT false,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, task_id),
  FOREIGN KEY (tenant_id, task_id) REFERENCES app.ai_task (tenant_id, id)
);

-- The intent is written before a tool runs; the primary key stops the same step running twice.
CREATE TABLE app.agent_step (
  tenant_id    uuid        NOT NULL,
  task_id      uuid        NOT NULL,
  step         smallint    NOT NULL CHECK (step BETWEEN 0 AND 20),
  tool         text        NOT NULL CHECK (length(tool) <= 60),
  tool_version integer     NOT NULL,
  args_sha256  text        NOT NULL CHECK (args_sha256 ~ '^[0-9a-f]{64}$'), -- arguments can quote a customer
  outcome      text        CHECK (outcome IN ('succeeded', 'denied', 'failed', 'unknown')),
  reason       text        CHECK (reason ~ '^[a-z_]{1,40}$'),
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  PRIMARY KEY (tenant_id, task_id, step),
  FOREIGN KEY (tenant_id, task_id) REFERENCES app.agent_run (tenant_id, task_id)
);

CREATE FUNCTION app.agent_run_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  allowed text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF app.current_principal() IS NOT NULL THEN
      RAISE EXCEPTION 'authorization denied: a run is started by the system' USING ERRCODE = '42501';
    END IF;
    IF NEW.state <> 'received' OR NEW.cancel_requested OR NOT EXISTS (
         SELECT 1 FROM app.ai_task t WHERE t.tenant_id = NEW.tenant_id AND t.id = NEW.task_id AND t.task = 'agent_reply'
           AND t.receipt_id = NEW.receipt_id AND t.requested_by = NEW.requested_by) THEN
      RAISE EXCEPTION 'run: starts as its task says' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.tenant_id <> OLD.tenant_id OR NEW.task_id <> OLD.task_id OR NEW.receipt_id <> OLD.receipt_id
     OR NEW.requested_by <> OLD.requested_by OR (OLD.cancel_requested AND NOT NEW.cancel_requested)
     OR OLD.state IN ('completed', 'handed_off', 'failed', 'cancelled', 'timed_out', 'requires_review') THEN
    RAISE EXCEPTION 'run: a finished run is not reopened' USING ERRCODE = '55000';
  END IF;
  NEW.updated_at := now();
  -- A person may only ask for it to stop.
  IF app.current_principal() IS NOT NULL THEN
    PERFORM app.require('ai.use');
    IF NEW.state <> OLD.state OR NEW.reason <> OLD.reason OR NOT NEW.cancel_requested THEN
      RAISE EXCEPTION 'authorization denied: a run is moved by the system' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.state <> OLD.state THEN
    allowed := CASE OLD.state
      WHEN 'received'  THEN ARRAY['planning', 'failed', 'cancelled', 'timed_out', 'requires_review']
      WHEN 'planning'  THEN ARRAY['executing', 'handed_off', 'failed', 'cancelled', 'timed_out', 'requires_review']
      WHEN 'executing' THEN ARRAY['composing', 'handed_off', 'failed', 'cancelled', 'timed_out', 'requires_review']
      WHEN 'composing' THEN ARRAY['completed', 'handed_off', 'failed', 'cancelled', 'timed_out', 'requires_review']
      ELSE ARRAY[]::text[]
    END;
    IF NOT coalesce(NEW.state = ANY (allowed), false) THEN
      RAISE EXCEPTION 'run: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.agent_run FOR EACH ROW EXECUTE FUNCTION app.agent_run_guard();

CREATE FUNCTION app.agent_step_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF app.current_principal() IS NOT NULL THEN
    RAISE EXCEPTION 'authorization denied: a step is written by the system' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.outcome := NULL;
    NEW.finished_at := NULL;
    NEW.started_at := now();
    RETURN NEW;
  END IF;
  IF OLD.outcome IS NOT NULL OR NEW.outcome IS NULL OR NEW.tool <> OLD.tool OR NEW.tool_version <> OLD.tool_version
     OR NEW.args_sha256 <> OLD.args_sha256 OR NEW.step <> OLD.step OR NEW.task_id <> OLD.task_id THEN
    RAISE EXCEPTION 'step: settled once' USING ERRCODE = '55000';
  END IF;
  NEW.finished_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.agent_step FOR EACH ROW EXECUTE FUNCTION app.agent_step_guard();

-- A task that ends without its run having ended (a stopped worker, say) leaves the run for a person.
CREATE FUNCTION app.agent_run_follows_task() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE app.agent_run SET state = 'requires_review', reason = 'interrupted'
  WHERE tenant_id = NEW.tenant_id AND task_id = NEW.id AND state IN ('received', 'planning', 'executing', 'composing');
  RETURN NULL;
END
$$;
CREATE TRIGGER agent_run_follows AFTER UPDATE OF status ON app.ai_task
  FOR EACH ROW WHEN (NEW.task = 'agent_reply' AND NEW.status IN ('failed', 'denied'))
  EXECUTE FUNCTION app.agent_run_follows_task();

CREATE TRIGGER record_new AFTER INSERT ON app.agent_run FOR EACH ROW EXECUTE FUNCTION app.ai_record('agent.run_started');
CREATE TRIGGER record AFTER UPDATE ON app.agent_run FOR EACH ROW EXECUTE FUNCTION app.ai_record('agent.run_changed');
CREATE TRIGGER record_new AFTER INSERT ON app.agent_step FOR EACH ROW EXECUTE FUNCTION app.ai_record('agent.tool_started');
CREATE TRIGGER record AFTER UPDATE ON app.agent_step FOR EACH ROW EXECUTE FUNCTION app.ai_record('agent.tool_finished');
CREATE TRIGGER never_removed BEFORE DELETE ON app.agent_run FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
CREATE TRIGGER never_removed BEFORE DELETE ON app.agent_step FOR EACH ROW EXECUTE FUNCTION ai.never_changed();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['agent_run', 'agent_step'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON app.agent_run, app.agent_step TO mr_app;

COMMIT;
