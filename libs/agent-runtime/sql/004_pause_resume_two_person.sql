-- migration: 004_pause_resume_two_person
-- domain: agent-runtime
-- purpose: a person may pause a run and resume it, where the workspace allows it (off by default); two-person approval, when
--   switched on, also covers agent definition versions
-- compatibility: expand
-- recovery: forward-only: once a run or task is paused the old checks cannot return; switch pause_allowed off to stop new pauses
-- tenant-impact: high
-- security-review: Phase 13; independent review pending
-- Requires agent-runtime 003 and ai-runtime 012. Applied as a superuser.
-- A paused run keeps nothing that was read. Resumed, it plans and reads again under the same definition, with the permissions
-- and published knowledge of that moment.

BEGIN;

CREATE FUNCTION ai.two_person_agent_version() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM ai.use_approval('agent_version', jsonb_build_object('agent', NEW.agent, 'purpose', NEW.purpose, 'tools', NEW.tools,
    'max_steps', NEW.max_steps, 'max_duration_ms', NEW.max_duration_ms), NEW.operator);
  RETURN NEW;
END
$$;
CREATE TRIGGER two_person BEFORE INSERT ON ai.agent_version FOR EACH ROW EXECUTE FUNCTION ai.two_person_agent_version();

ALTER TABLE app.agent_policy ADD COLUMN pause_allowed boolean NOT NULL DEFAULT false;
ALTER TABLE app.agent_run ADD COLUMN pause_requested boolean NOT NULL DEFAULT false;
ALTER TABLE app.agent_run ADD COLUMN resumed boolean NOT NULL DEFAULT false;
ALTER TABLE app.agent_run DROP CONSTRAINT agent_run_state_check;
ALTER TABLE app.agent_run ADD CONSTRAINT agent_run_state_check CHECK (state IN
  ('received', 'planning', 'executing', 'composing', 'paused', 'completed', 'handed_off', 'failed', 'cancelled', 'timed_out',
   'requires_review'));
-- A resumed run numbers its steps after the ones already recorded.
ALTER TABLE app.agent_step DROP CONSTRAINT agent_step_step_check;
ALTER TABLE app.agent_step ADD CONSTRAINT agent_step_step_check CHECK (step BETWEEN 0 AND 200);
ALTER TABLE app.ai_task ADD COLUMN resumed_at timestamptz;
ALTER TABLE app.ai_task DROP CONSTRAINT ai_task_status_check;
ALTER TABLE app.ai_task ADD CONSTRAINT ai_task_status_check
  CHECK (status IN ('queued', 'running', 'paused', 'succeeded', 'failed', 'denied'));

-- As 010, and a paused task follows what a person did to its run.
CREATE OR REPLACE FUNCTION app.ai_task_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND app.current_principal() IS NOT NULL THEN
    PERFORM app.require('ai.use');
    IF NOT ((OLD.status = 'queued' AND NEW.status = 'denied' AND NEW.outcome = 'cancelled'
             OR pg_trigger_depth() >= 2 AND OLD.status = 'paused'
                AND (NEW.status = 'queued' OR NEW.status = 'denied' AND NEW.outcome = 'cancelled'))
            AND NEW.tenant_id = OLD.tenant_id AND NEW.task = OLD.task AND NEW.receipt_id = OLD.receipt_id
            AND NEW.generation = OLD.generation AND NEW.requested_by IS NOT DISTINCT FROM OLD.requested_by
            AND NEW.routing = OLD.routing) THEN
      RAISE EXCEPTION 'authorization denied: a task is run by the system' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF app.current_principal() IS NOT NULL THEN
      PERFORM app.require('ai.use');
    END IF;
    IF NEW.status <> 'queued' THEN
      RAISE EXCEPTION 'task: starts queued' USING ERRCODE = '55000';
    END IF;
    NEW.requested_by := app.current_principal();
  ELSIF NEW.tenant_id <> OLD.tenant_id OR NEW.task <> OLD.task OR NEW.receipt_id <> OLD.receipt_id
        OR NEW.generation <> OLD.generation OR OLD.status IN ('succeeded', 'failed', 'denied') THEN
    RAISE EXCEPTION 'task: a finished task is not reopened' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION app.ai_task_transition() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT coalesce(OLD.status = 'queued' AND NEW.status = 'running'
          OR OLD.status = 'queued' AND NEW.status = 'denied' AND NEW.outcome = 'cancelled'
          OR OLD.status = 'running' AND NEW.status IN ('queued', 'succeeded', 'failed', 'denied')
          OR OLD.status = 'running' AND NEW.status = 'paused' AND NEW.task = 'agent_reply'
          OR OLD.status = 'paused' AND NEW.status = 'queued'
          OR OLD.status = 'paused' AND NEW.status = 'denied' AND NEW.outcome = 'cancelled', false) THEN
    RAISE EXCEPTION 'task: % cannot become %', OLD.status, NEW.status USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION app.agent_run_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  allowed text[];
  p       app.agent_policy;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF app.current_principal() IS NOT NULL THEN
      RAISE EXCEPTION 'authorization denied: a run is started by the system' USING ERRCODE = '42501';
    END IF;
    IF NEW.state <> 'received' OR NEW.cancel_requested OR NEW.pause_requested OR NEW.resumed OR NOT EXISTS (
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
  -- A person may ask it to stop or to pause, and may resume or cancel a paused run. A change made by another trigger (the run
  -- following its task) is the system's, whoever's statement started it.
  IF app.current_principal() IS NOT NULL AND pg_trigger_depth() < 2 THEN
    PERFORM app.require('ai.use');
    IF OLD.state = 'paused' AND NEW.state = 'received' AND NOT NEW.cancel_requested AND NOT NEW.pause_requested THEN
      -- The same limits a new run meets, under the same lock.
      PERFORM pg_advisory_xact_lock(hashtextextended('agent_admission:' || NEW.tenant_id::text, 0));
      SELECT * INTO p FROM app.agent_policy WHERE tenant_id = NEW.tenant_id;
      IF NOT coalesce(p.enabled, true) OR (SELECT a.state FROM ai.agent a WHERE a.agent = NEW.agent) IS DISTINCT FROM 'ACTIVE' THEN
        RAISE EXCEPTION 'agent_disabled' USING ERRCODE = '55000';
      END IF;
      IF (SELECT count(*) FROM app.agent_run r WHERE r.tenant_id = NEW.tenant_id
            AND r.state IN ('received', 'planning', 'executing', 'composing')) >= coalesce(p.max_concurrent, 2) THEN
        RAISE EXCEPTION 'agent_busy' USING ERRCODE = '55000';
      END IF;
      NEW.resumed := true;
      NEW.reason := '';
    ELSIF OLD.state = 'paused' AND NEW.state = 'cancelled' AND NEW.cancel_requested THEN
      NEW.reason := 'cancelled';
    ELSIF NEW.state = OLD.state AND NEW.reason = OLD.reason AND NEW.resumed = OLD.resumed AND OLD.state <> 'paused'
          AND (NEW.cancel_requested OR NEW.pause_requested) THEN
      IF NEW.pause_requested AND NOT OLD.pause_requested
         AND NOT coalesce((SELECT x.pause_allowed FROM app.agent_policy x WHERE x.tenant_id = NEW.tenant_id), false) THEN
        RAISE EXCEPTION 'pause_not_allowed' USING ERRCODE = '55000';
      END IF;
    ELSE
      RAISE EXCEPTION 'authorization denied: a run is moved by the system' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.state <> OLD.state THEN
    allowed := CASE OLD.state
      WHEN 'received'  THEN ARRAY['planning', 'paused', 'failed', 'cancelled', 'timed_out', 'requires_review']
      WHEN 'planning'  THEN ARRAY['executing', 'paused', 'handed_off', 'failed', 'cancelled', 'timed_out', 'requires_review']
      WHEN 'executing' THEN ARRAY['composing', 'paused', 'handed_off', 'failed', 'cancelled', 'timed_out', 'requires_review']
      WHEN 'composing' THEN ARRAY['completed', 'paused', 'handed_off', 'failed', 'cancelled', 'timed_out', 'requires_review']
      ELSE ARRAY[]::text[]
    END;
    IF NOT coalesce(NEW.state = ANY (allowed), false) OR (NEW.state = 'paused' AND NOT NEW.pause_requested) THEN
      RAISE EXCEPTION 'run: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

-- The task is paused, queued again or ended in the transaction that moves the run.
CREATE FUNCTION app.agent_run_pause_task() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.state = 'paused' THEN
    UPDATE app.ai_task SET status = 'paused' WHERE tenant_id = NEW.tenant_id AND id = NEW.task_id AND status = 'running';
  ELSIF NEW.state = 'received' THEN
    UPDATE app.ai_task SET status = 'queued', resumed_at = now()
    WHERE tenant_id = NEW.tenant_id AND id = NEW.task_id AND status = 'paused';
  ELSIF NEW.state = 'cancelled' THEN
    UPDATE app.ai_task SET status = 'denied', outcome = 'cancelled', finished_at = now()
    WHERE tenant_id = NEW.tenant_id AND id = NEW.task_id AND status = 'paused';
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER pause_task AFTER UPDATE OF state ON app.agent_run
  FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state AND (OLD.state = 'paused' OR NEW.state = 'paused'))
  EXECUTE FUNCTION app.agent_run_pause_task();

COMMIT;
