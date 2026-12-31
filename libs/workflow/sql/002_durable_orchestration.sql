-- migration: 002_durable_orchestration
-- domain: workflow
-- purpose: Phase 17. Steps that wait for a business decision, a signal or a person's task; suspension, termination, start
--   keys, deadlines and definition states; backoff and quarantine for a run that cannot be moved; compensation as a new run
--   that a person starts. Existing definitions and runs behave as before.
-- compatibility: expand
-- recovery: forward-only: set ai.workflow_switch to DISABLED to stop the runner; revoke workflow.operate to stop the new
--   controls. The replaced functions keep every move the earlier ones allowed.
-- tenant-impact: high
-- index-lock-ack: indexes on app.workflow_run are built on a table that has had no production use
-- security-review: Phase 17; independent review pending
-- dynamic-sql-reviewed: policies and revokes for new tables, names fixed in the statement
-- Requires workflow 001, policy 003, execution 002. Applied as a superuser.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('workflow.operate', 'Complete workflow tasks, send signals, and suspend or recover runs', false);
INSERT INTO identity.role_permission (role, permission) VALUES
  ('tenant_admin', 'workflow.operate'), ('support_agent', 'workflow.operate');

-- ---- steps -------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION app.workflow_steps_valid(p_steps jsonb) RETURNS boolean LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  s       jsonb;
  kind    text;
  allowed text[];
BEGIN
  IF jsonb_typeof(p_steps) <> 'array' OR jsonb_array_length(p_steps) NOT BETWEEN 1 AND 20 THEN
    RETURN false;
  END IF;
  FOR s IN SELECT e.value FROM jsonb_array_elements(p_steps) e LOOP
    IF jsonb_typeof(s) <> 'object' THEN
      RETURN false;
    END IF;
    kind := s ->> 'kind';
    allowed := CASE kind
      WHEN 'action' THEN ARRAY['kind', 'operation', 'compensate']
      WHEN 'approval' THEN ARRAY['kind', 'approvals', 'expiresMinutes']
      WHEN 'wait' THEN ARRAY['kind', 'minutes']
      WHEN 'decision' THEN ARRAY['kind', 'decisionType', 'timeoutMinutes']
      WHEN 'signal' THEN ARRAY['kind', 'signal', 'timeoutMinutes', 'onTimeout']
      WHEN 'task' THEN ARRAY['kind', 'title', 'timeoutMinutes', 'onTimeout'] END;
    IF allowed IS NULL OR s - allowed <> '{}'::jsonb THEN
      RETURN false;
    END IF;
    IF kind = 'action' THEN
      IF NOT EXISTS (SELECT 1 FROM ai.operation_type t WHERE t.operation = s ->> 'operation')
         OR (s ? 'compensate' AND NOT EXISTS (SELECT 1 FROM ai.operation_type t WHERE t.operation = s ->> 'compensate')) THEN
        RETURN false;
      END IF;
    ELSIF kind = 'approval' THEN
      IF coalesce(s ->> 'approvals', '') !~ '^[1-5]$' OR coalesce(s ->> 'expiresMinutes', '') !~ '^[1-9][0-9]{0,4}$'
         OR (s ->> 'expiresMinutes')::integer > 43200 THEN
        RETURN false;
      END IF;
    ELSIF kind = 'wait' THEN
      IF coalesce(s ->> 'minutes', '') !~ '^[1-9][0-9]{0,4}$' OR (s ->> 'minutes')::integer > 43200 THEN
        RETURN false;
      END IF;
    ELSE
      -- every other wait has a deadline
      IF coalesce(s ->> 'timeoutMinutes', '') !~ '^[1-9][0-9]{0,4}$' OR (s ->> 'timeoutMinutes')::integer > 43200 THEN
        RETURN false;
      END IF;
      IF kind = 'decision' AND coalesce(s ->> 'decisionType', '') !~ '^[a-z][a-z0-9_.-]{2,79}$' THEN
        RETURN false;
      END IF;
      IF kind = 'signal' AND coalesce(s ->> 'signal', '') !~ '^[a-z][a-z0-9_]{1,59}$' THEN
        RETURN false;
      END IF;
      IF kind = 'task' AND length(btrim(coalesce(s ->> 'title', ''))) NOT BETWEEN 3 AND 200 THEN
        RETURN false;
      END IF;
      IF kind <> 'decision' AND coalesce(s ->> 'onTimeout', '') NOT IN ('fail', 'continue') THEN
        RETURN false;
      END IF;
    END IF;
  END LOOP;
  RETURN true;
END
$$;

-- ---- which versions may be started. No row means active, as every version was before this migration. --------------------------
CREATE TABLE app.workflow_version_state (
  tenant_id  uuid        NOT NULL,
  name       text        NOT NULL,
  version    integer     NOT NULL,
  state      text        NOT NULL CHECK (state IN ('draft', 'active', 'retired')),
  changed_by uuid        NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, name, version),
  FOREIGN KEY (tenant_id, name, version) REFERENCES app.workflow_definition (tenant_id, name, version)
);
CREATE FUNCTION app.workflow_version_state_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'workflow: a version state is never removed' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a version is released by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('policy.manage');
  IF TG_OP = 'UPDATE' THEN
    IF NOT ((OLD.state = 'draft' AND NEW.state IN ('active', 'retired')) OR (OLD.state = 'active' AND NEW.state = 'retired')) THEN
      RAISE EXCEPTION 'workflow: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
    END IF;
    IF OLD.state = 'draft' AND NEW.state = 'active' AND app.current_principal() =
       (SELECT d.created_by FROM app.workflow_definition d WHERE d.tenant_id = OLD.tenant_id AND d.name = OLD.name AND d.version = OLD.version) THEN
      RAISE EXCEPTION 'authorization denied: someone else releases a draft' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.changed_by := app.current_principal();
  NEW.changed_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.workflow_version_state
  FOR EACH ROW EXECUTE FUNCTION app.workflow_version_state_guard();

-- ---- runs ------------------------------------------------------------------------------------------------------------------
ALTER TABLE app.workflow_run
  ADD COLUMN start_key    text CHECK (start_key ~ '^[A-Za-z0-9_.:-]{8,200}$'),
  ADD COLUMN deadline_at  timestamptz,
  ADD COLUMN suspended_at timestamptz,
  ADD COLUMN suspended_by uuid,
  ADD COLUMN compensates  uuid;
ALTER TABLE app.workflow_run DROP CONSTRAINT workflow_run_state_check;
ALTER TABLE app.workflow_run ADD CONSTRAINT workflow_run_state_check CHECK (state IN ('running', 'waiting_action',
  'waiting_approval', 'waiting_time', 'waiting_decision', 'waiting_signal', 'waiting_task', 'needs_attention', 'succeeded',
  'failed', 'cancelled')) NOT VALID;
ALTER TABLE app.workflow_run VALIDATE CONSTRAINT workflow_run_state_check;
CREATE UNIQUE INDEX workflow_run_start_key ON app.workflow_run (tenant_id, start_key) WHERE start_key IS NOT NULL;
CREATE UNIQUE INDEX workflow_one_compensation ON app.workflow_run (tenant_id, compensates)
  WHERE compensates IS NOT NULL AND state NOT IN ('failed', 'cancelled');

-- ---- signals, tasks and faults ----------------------------------------------------------------------------------------------
CREATE TABLE app.workflow_signal (
  tenant_id       uuid        NOT NULL,
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  run_id          uuid        NOT NULL,
  name            text        NOT NULL CHECK (name ~ '^[a-z][a-z0-9_]{1,59}$'),
  idempotency_key text        NOT NULL CHECK (idempotency_key ~ '^[A-Za-z0-9_.:-]{8,200}$'),
  note            text        CHECK (length(note) <= 500),
  sent_by         uuid        NOT NULL,
  received_at     timestamptz NOT NULL DEFAULT now(),
  consumed_step   integer,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, run_id, idempotency_key),
  FOREIGN KEY (tenant_id, run_id) REFERENCES app.workflow_run (tenant_id, id)
);

-- A task is work for a person. Completing it is not an approval and permits nothing.
CREATE TABLE app.workflow_task (
  tenant_id    uuid        NOT NULL,
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  run_id       uuid        NOT NULL,
  step         integer     NOT NULL,
  title        text        NOT NULL,
  state        text        NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'claimed', 'completed', 'expired', 'cancelled')),
  claimed_by   uuid,
  outcome      text        CHECK (outcome IN ('done', 'declined')),
  note         text        CHECK (length(note) <= 1000),
  completed_by uuid,
  completed_at timestamptz,
  due_at       timestamptz NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, run_id, step),
  FOREIGN KEY (tenant_id, run_id) REFERENCES app.workflow_run (tenant_id, id)
);

-- A run the runner could not move: tried again later, and set aside after eight failures.
CREATE TABLE app.workflow_fault (
  tenant_id       uuid        NOT NULL,
  run_id          uuid        NOT NULL,
  failures        integer     NOT NULL,
  code            text        CHECK (length(code) <= 40),
  next_attempt_at timestamptz NOT NULL,
  quarantined     boolean     NOT NULL,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, run_id),
  FOREIGN KEY (tenant_id, run_id) REFERENCES app.workflow_run (tenant_id, id)
);

CREATE OR REPLACE FUNCTION app.workflow_run_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who    uuid := app.current_principal();
  d      app.workflow_definition;
  orig   app.workflow_run;
  plan   jsonb;
  s      jsonb;
  i      integer;
  n      integer;
  done   boolean;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF who IS NULL THEN
      RAISE EXCEPTION 'authorization denied: a workflow is started by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require('action.request');
    IF (SELECT w.state FROM ai.workflow_switch w) IS DISTINCT FROM 'ACTIVE' THEN
      RAISE EXCEPTION 'workflow: workflows are switched off on this platform' USING ERRCODE = '55000';
    END IF;
    -- One workspace cannot fill the runner. The figure is a starting guess, not a measured capacity.
    IF (SELECT count(*) FROM app.workflow_run r WHERE r.tenant_id = NEW.tenant_id
          AND r.state NOT IN ('succeeded', 'failed', 'cancelled')) >= 1000 THEN
      RAISE EXCEPTION 'workflow: too many runs are open' USING ERRCODE = '54000';
    END IF;
    IF NEW.deadline_at IS NOT NULL AND (NEW.deadline_at <= now() OR NEW.deadline_at > now() + interval '90 days') THEN
      RAISE EXCEPTION 'workflow: the deadline must be within the next 90 days' USING ERRCODE = '23514';
    END IF;
    IF NEW.compensates IS NULL THEN
      SELECT x.* INTO d FROM app.workflow_definition x WHERE x.tenant_id = NEW.tenant_id AND x.name = NEW.name
        AND NOT EXISTS (SELECT 1 FROM app.workflow_version_state v WHERE v.tenant_id = x.tenant_id AND v.name = x.name
                        AND v.version = x.version AND v.state <> 'active')
        ORDER BY x.version DESC LIMIT 1;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'no such workflow' USING ERRCODE = '55000';
      END IF;
      NEW.version := d.version;
      plan := d.steps;
    ELSE
      SELECT * INTO orig FROM app.workflow_run r WHERE r.tenant_id = NEW.tenant_id AND r.id = NEW.compensates FOR UPDATE;
      IF NOT FOUND OR orig.state NOT IN ('failed', 'cancelled') OR orig.compensates IS NOT NULL THEN
        RAISE EXCEPTION 'workflow: only a failed or cancelled run is undone' USING ERRCODE = '55000';
      END IF;
      -- Until every action has a known outcome, what there is to undo is not known.
      IF EXISTS (SELECT 1 FROM app.operation o WHERE o.tenant_id = orig.tenant_id AND o.workflow_run_id = orig.id
           AND o.state IN ('awaiting_approval', 'approved', 'executing', 'retrying', 'unknown')) THEN
        RAISE EXCEPTION 'workflow: settle the run''s open and unknown actions first' USING ERRCODE = '55000';
      END IF;
      SELECT jsonb_agg(jsonb_build_object('kind', 'action', 'operation', e.value ->> 'compensate') ORDER BY e.ordinality DESC)
        INTO plan FROM jsonb_array_elements(orig.steps) WITH ORDINALITY e
        WHERE e.value ? 'compensate' AND EXISTS (SELECT 1 FROM app.operation o WHERE o.tenant_id = orig.tenant_id
              AND o.workflow_run_id = orig.id AND o.workflow_step = e.ordinality - 1 AND o.state = 'succeeded');
      IF plan IS NULL THEN
        RAISE EXCEPTION 'workflow: nothing that was done declares how to undo it' USING ERRCODE = '55000';
      END IF;
      NEW.name := orig.name;
      NEW.version := orig.version;
    END IF;
    IF NEW.payload IS NULL OR jsonb_typeof(NEW.payload) <> 'object' THEN
      RAISE EXCEPTION 'workflow: give the arguments of each action step' USING ERRCODE = '23514';
    END IF;
    n := 0;
    FOR i IN 0 .. jsonb_array_length(plan) - 1 LOOP
      s := plan -> i;
      IF s ->> 'kind' = 'action' THEN
        n := n + 1;
        IF NOT EXISTS (SELECT 1 FROM ai.operation_type t WHERE t.operation = s ->> 'operation'
                       AND app.operation_arguments_valid(t.fields, NEW.payload -> (i::text))) THEN
          RAISE EXCEPTION 'workflow: the arguments of step % do not fit its type', i USING ERRCODE = '23514';
        END IF;
      END IF;
    END LOOP;
    IF (SELECT count(*) FROM jsonb_object_keys(NEW.payload)) <> n THEN
      RAISE EXCEPTION 'workflow: arguments were given for steps that are not actions' USING ERRCODE = '23514';
    END IF;
    NEW.steps := plan;
    NEW.state := 'running';
    NEW.current_step := 0;
    NEW.resume_at := NULL;
    NEW.outcome_code := NULL;
    NEW.started_by := who;
    NEW.created_at := now();
    NEW.finished_at := NULL;
    NEW.suspended_at := NULL;
    NEW.suspended_by := NULL;
    RETURN NEW;
  END IF;

  IF (NEW.name, NEW.version, NEW.steps, NEW.started_by, NEW.reason, NEW.created_at, NEW.start_key, NEW.deadline_at, NEW.compensates)
     IS DISTINCT FROM
     (OLD.name, OLD.version, OLD.steps, OLD.started_by, OLD.reason, OLD.created_at, OLD.start_key, OLD.deadline_at, OLD.compensates) THEN
    RAISE EXCEPTION 'workflow: a run is not rewritten' USING ERRCODE = '55000';
  END IF;
  IF NEW.payload IS DISTINCT FROM OLD.payload THEN
    IF NEW.payload IS NOT NULL OR NEW.state <> OLD.state OR OLD.state NOT IN ('succeeded', 'failed', 'cancelled') THEN
      RAISE EXCEPTION 'workflow: arguments are only erased, once the run has ended' USING ERRCODE = '55000';
    END IF;
    IF who IS NULL THEN
      RAISE EXCEPTION 'authorization denied: arguments are erased by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require('policy.manage');
    OLD.payload := NULL;
    RETURN OLD;
  END IF;
  IF OLD.state IN ('succeeded', 'failed', 'cancelled') THEN
    RAISE EXCEPTION 'workflow: the run has ended' USING ERRCODE = '55000';
  END IF;

  IF (NEW.suspended_at IS NULL) <> (OLD.suspended_at IS NULL) AND NEW.state = OLD.state THEN
    IF who IS NULL THEN
      RAISE EXCEPTION 'authorization denied: a run is suspended by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require('workflow.operate');
    PERFORM app.require('action.approve');
    NEW.current_step := OLD.current_step;
    IF OLD.suspended_at IS NULL THEN
      NEW.suspended_at := now();
      NEW.suspended_by := who;
      NEW.resume_at := OLD.resume_at;
    ELSE
      NEW.suspended_by := NULL;
      NEW.resume_at := OLD.resume_at + (now() - OLD.suspended_at); -- time spent suspended does not count
    END IF;
    RETURN NEW;
  END IF;
  NEW.suspended_at := OLD.suspended_at;
  NEW.suspended_by := OLD.suspended_by;

  IF NEW.state = 'cancelled' THEN
    IF who IS NULL THEN
      RAISE EXCEPTION 'authorization denied: a run is cancelled by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require(CASE WHEN who = OLD.started_by THEN 'action.request' ELSE 'action.approve' END);
    NEW.current_step := OLD.current_step;
    NEW.finished_at := now();
    RETURN NEW;
  END IF;

  IF who IS NOT NULL THEN
    IF NEW.state = 'failed' AND NEW.outcome_code = 'terminated' THEN
      PERFORM app.require('workflow.operate');
      PERFORM app.require('action.approve');
      NEW.current_step := OLD.current_step;
      NEW.finished_at := now();
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'authorization denied: a run is moved by the runner' USING ERRCODE = '42501';
  END IF;
  IF OLD.suspended_at IS NOT NULL THEN
    RAISE EXCEPTION 'workflow: the run is suspended' USING ERRCODE = '55000';
  END IF;

  s := OLD.steps -> OLD.current_step;
  IF NEW.state = 'failed' THEN
    NEW.current_step := OLD.current_step;
    NEW.finished_at := now();
  ELSIF OLD.state = 'running' AND NEW.current_step = OLD.current_step THEN
    IF NEW.state = 'succeeded' AND s IS NULL THEN
      NEW.finished_at := now();
    ELSIF NEW.state = 'waiting_action' AND s ->> 'kind' = 'action' THEN
      NEW.resume_at := NULL;
    ELSIF NEW.state = 'waiting_approval' AND s ->> 'kind' = 'approval' THEN
      NEW.resume_at := now() + make_interval(mins => (s ->> 'expiresMinutes')::integer);
    ELSIF NEW.state = 'waiting_time' AND s ->> 'kind' = 'wait' THEN
      NEW.resume_at := now() + make_interval(mins => (s ->> 'minutes')::integer);
    ELSIF NEW.state = 'waiting_' || (s ->> 'kind') AND s ->> 'kind' IN ('decision', 'signal', 'task') THEN
      NEW.resume_at := now() + make_interval(mins => (s ->> 'timeoutMinutes')::integer);
    ELSE
      RAISE EXCEPTION 'workflow: that is not the next step' USING ERRCODE = '55000';
    END IF;
  ELSIF NEW.state = 'running' AND NEW.current_step = OLD.current_step + 1 THEN
    done := CASE
      WHEN OLD.state = 'waiting_time' THEN OLD.resume_at <= now()
      WHEN OLD.state = 'waiting_approval' THEN
        (SELECT count(*) FROM app.workflow_approval a WHERE a.tenant_id = OLD.tenant_id AND a.run_id = OLD.id
           AND a.step = OLD.current_step AND a.decision = 'approved') >= (s ->> 'approvals')::integer
        AND NOT EXISTS (SELECT 1 FROM app.workflow_approval a WHERE a.tenant_id = OLD.tenant_id AND a.run_id = OLD.id
           AND a.step = OLD.current_step AND a.decision = 'rejected')
      WHEN OLD.state IN ('waiting_action', 'needs_attention') THEN
        EXISTS (SELECT 1 FROM app.operation o WHERE o.tenant_id = OLD.tenant_id AND o.workflow_run_id = OLD.id
           AND o.workflow_step = OLD.current_step AND o.state = 'succeeded')
      WHEN OLD.state = 'waiting_decision' THEN
        -- the latest decision about this run, of this type: Phase 15 decides, the run only reads
        coalesce((SELECT x.outcome IN ('APPROVED_BY_POLICY', 'CONDITIONALLY_ELIGIBLE') FROM app.decision_record x
           WHERE x.tenant_id = OLD.tenant_id AND x.subject_type = 'workflow_run' AND x.subject_id = OLD.id::text
             AND x.decision_type = s ->> 'decisionType' ORDER BY x.evaluated_at DESC LIMIT 1), false)
      WHEN OLD.state = 'waiting_signal' THEN
        EXISTS (SELECT 1 FROM app.workflow_signal g WHERE g.tenant_id = OLD.tenant_id AND g.run_id = OLD.id
           AND g.name = s ->> 'signal' AND g.consumed_step IS NULL)
        OR (OLD.resume_at <= now() AND s ->> 'onTimeout' = 'continue')
      WHEN OLD.state = 'waiting_task' THEN
        EXISTS (SELECT 1 FROM app.workflow_task t WHERE t.tenant_id = OLD.tenant_id AND t.run_id = OLD.id
           AND t.step = OLD.current_step AND t.state = 'completed' AND t.outcome = 'done')
        OR (OLD.resume_at <= now() AND s ->> 'onTimeout' = 'continue')
      ELSE false END;
    IF NOT coalesce(done, false) THEN
      RAISE EXCEPTION 'workflow: the step is not finished' USING ERRCODE = '55000';
    END IF;
    NEW.resume_at := NULL;
  ELSIF OLD.state = 'waiting_action' AND NEW.state = 'needs_attention' AND NEW.current_step = OLD.current_step THEN
    NEW.resume_at := NULL;
  ELSE
    RAISE EXCEPTION 'workflow: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION app.workflow_run_recorded() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  s jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.suspended_at IS NULL) <> (OLD.suspended_at IS NULL) THEN
      INSERT INTO app.workflow_history (tenant_id, run_id, step, state, code) VALUES (NEW.tenant_id, NEW.id, NEW.current_step,
        NEW.state, CASE WHEN NEW.suspended_at IS NULL THEN 'resumed' ELSE 'suspended' END);
    END IF;
    IF NEW.state = OLD.state AND NEW.current_step = OLD.current_step THEN
      RETURN NULL;
    END IF;
  END IF;
  INSERT INTO app.workflow_history (tenant_id, run_id, step, state, code)
  VALUES (NEW.tenant_id, NEW.id, NEW.current_step, NEW.state, NEW.outcome_code);
  s := NEW.steps -> NEW.current_step;
  IF NEW.state = 'waiting_task' THEN
    INSERT INTO app.workflow_task (tenant_id, run_id, step, title, due_at)
    VALUES (NEW.tenant_id, NEW.id, NEW.current_step, s ->> 'title', NEW.resume_at);
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.state = 'waiting_signal' AND NEW.current_step > OLD.current_step THEN
      UPDATE app.workflow_signal SET consumed_step = OLD.current_step WHERE tenant_id = NEW.tenant_id AND id =
        (SELECT g.id FROM app.workflow_signal g WHERE g.tenant_id = NEW.tenant_id AND g.run_id = NEW.id
         AND g.name = OLD.steps -> OLD.current_step ->> 'signal' AND g.consumed_step IS NULL ORDER BY g.received_at LIMIT 1);
    END IF;
    IF OLD.state = 'waiting_task' AND NEW.current_step > OLD.current_step THEN
      UPDATE app.workflow_task SET state = 'expired' WHERE tenant_id = NEW.tenant_id AND run_id = NEW.id
        AND step = OLD.current_step AND state IN ('open', 'claimed');
    END IF;
    -- It moved: earlier failures to move it are over.
    UPDATE app.workflow_fault SET failures = 0, quarantined = false WHERE tenant_id = NEW.tenant_id AND run_id = NEW.id;
  END IF;
  IF NEW.state IN ('succeeded', 'failed', 'cancelled') THEN
    UPDATE app.workflow_task SET state = 'cancelled' WHERE tenant_id = NEW.tenant_id AND run_id = NEW.id
      AND state IN ('open', 'claimed');
  END IF;
  -- A cancelled or terminated run takes back what has not left. What is already being sent is recorded as it turns out.
  IF NEW.state = 'cancelled' OR (NEW.state = 'failed' AND NEW.outcome_code = 'terminated') THEN
    UPDATE app.operation SET state = 'cancelled' WHERE tenant_id = NEW.tenant_id AND workflow_run_id = NEW.id
      AND state IN ('awaiting_approval', 'approved');
    UPDATE app.operation SET state = 'unknown' WHERE tenant_id = NEW.tenant_id AND workflow_run_id = NEW.id AND state = 'retrying';
  END IF;
  RETURN NULL;
END
$$;

CREATE FUNCTION app.workflow_signal_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'signal: never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF pg_trigger_depth() < 2 OR OLD.consumed_step IS NOT NULL
       OR (NEW.run_id, NEW.name, NEW.sent_by, NEW.received_at) IS DISTINCT FROM (OLD.run_id, OLD.name, OLD.sent_by, OLD.received_at) THEN
      RAISE EXCEPTION 'signal: it is not rewritten' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a signal is sent by a signed-in principal' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('workflow.operate');
  IF NOT EXISTS (SELECT 1 FROM app.workflow_run r, jsonb_array_elements(r.steps) e WHERE r.tenant_id = NEW.tenant_id
       AND r.id = NEW.run_id AND r.state NOT IN ('succeeded', 'failed', 'cancelled') AND e.value ->> 'signal' = NEW.name) THEN
    RAISE EXCEPTION 'signal: no open run waits for that' USING ERRCODE = '55000';
  END IF;
  NEW.sent_by := app.current_principal();
  NEW.received_at := now();
  NEW.consumed_step := NULL;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.workflow_signal
  FOR EACH ROW EXECUTE FUNCTION app.workflow_signal_guard();

CREATE FUNCTION app.workflow_task_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who uuid := app.current_principal();
BEGIN
  IF TG_OP = 'DELETE' OR (TG_OP = 'INSERT' AND pg_trigger_depth() < 2) THEN
    RAISE EXCEPTION 'task: tasks are made by the run and never removed' USING ERRCODE = '42501';
  END IF;
  IF TG_OP = 'INSERT' THEN
    RETURN NEW;
  END IF;
  IF (NEW.run_id, NEW.step, NEW.title, NEW.due_at, NEW.created_at)
     IS DISTINCT FROM (OLD.run_id, OLD.step, OLD.title, OLD.due_at, OLD.created_at) OR OLD.state NOT IN ('open', 'claimed') THEN
    RAISE EXCEPTION 'task: it is not rewritten' USING ERRCODE = '55000';
  END IF;
  IF NEW.state IN ('expired', 'cancelled') THEN
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'task: only the run ends a task' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF who IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a task is done by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('workflow.operate');
  IF EXISTS (SELECT 1 FROM app.workflow_run r WHERE r.tenant_id = OLD.tenant_id AND r.id = OLD.run_id AND r.suspended_at IS NOT NULL) THEN
    RAISE EXCEPTION 'task: the run is suspended' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = 'claimed' AND OLD.state = 'open' THEN
    NEW.claimed_by := who;
    NEW.outcome := NULL;
    NEW.completed_by := NULL;
    NEW.completed_at := NULL;
  ELSIF NEW.state = 'open' AND OLD.state = 'claimed' THEN
    -- the claimer hands it back, or someone with more authority takes it from them
    IF who <> OLD.claimed_by THEN
      PERFORM app.require('action.approve');
    END IF;
    NEW.claimed_by := NULL;
  ELSIF NEW.state = 'completed' THEN
    IF OLD.state = 'claimed' AND who <> OLD.claimed_by THEN
      RAISE EXCEPTION 'task: someone else has claimed it' USING ERRCODE = '55000';
    END IF;
    IF NEW.outcome IS NULL THEN
      RAISE EXCEPTION 'task: say done or declined' USING ERRCODE = '23514';
    END IF;
    NEW.completed_by := who;
    NEW.completed_at := now();
  ELSE
    RAISE EXCEPTION 'task: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.workflow_task
  FOR EACH ROW EXECUTE FUNCTION app.workflow_task_guard();

CREATE FUNCTION app.workflow_fault_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'fault: never removed' USING ERRCODE = '55000';
  END IF;
  IF pg_trigger_depth() > 1 THEN
    RETURN NEW; -- the run moved
  END IF;
  IF app.current_principal() IS NOT NULL THEN
    PERFORM app.require('workflow.operate'); -- a person asks for another try
    NEW.failures := 0;
    NEW.quarantined := false;
    NEW.next_attempt_at := now();
  ELSE
    NEW.failures := CASE WHEN TG_OP = 'UPDATE' THEN OLD.failures + 1 ELSE 1 END;
    NEW.quarantined := NEW.failures >= 8;
    NEW.next_attempt_at := now() + least(interval '30 seconds' * (2 ^ least(NEW.failures - 1, 10)), interval '1 hour');
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.workflow_fault
  FOR EACH ROW EXECUTE FUNCTION app.workflow_fault_guard();

-- ---- a suspended or ended run's actions are not sent. They are not refused either: they wait for a person to cancel them ----
-- The runner cannot cancel an action, so this is what stops one leaving after its run missed a deadline.
CREATE FUNCTION app.workflow_action_held(p_tenant uuid, p_operation_id uuid) RETURNS boolean LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
  SELECT EXISTS (SELECT 1 FROM app.operation o JOIN app.workflow_run r ON r.tenant_id = o.tenant_id AND r.id = o.workflow_run_id
                 WHERE o.tenant_id = p_tenant AND o.id = p_operation_id
                   AND (r.suspended_at IS NOT NULL OR r.state IN ('failed', 'cancelled')))
$$;
CREATE FUNCTION app.workflow_operation_hold() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF app.workflow_action_held(OLD.tenant_id, OLD.id) THEN
    RETURN NULL;
  END IF;
  RETURN NEW;
END
$$;
-- Named to run after the action's own guard and before the authorization gate, so that a held action uses no grant.
CREATE TRIGGER y_workflow_hold BEFORE UPDATE ON app.operation
  FOR EACH ROW WHEN (NEW.state = 'executing' AND OLD.state IN ('approved', 'retrying'))
  EXECUTE FUNCTION app.workflow_operation_hold();

-- ---- isolation ------------------------------------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['workflow_version_state', 'workflow_signal', 'workflow_task', 'workflow_fault'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON app.%I TO mr_app', t);
  END LOOP;
END $$;
GRANT SELECT (tenant_id, state, suspended_at, deadline_at) ON app.workflow_run TO mr_maintenance;
GRANT SELECT (tenant_id, state, due_at) ON app.workflow_task TO mr_maintenance;
GRANT SELECT (tenant_id, quarantined) ON app.workflow_fault TO mr_maintenance;
CREATE POLICY counts ON app.workflow_task FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY counts ON app.workflow_fault FOR SELECT TO mr_maintenance USING (true);

COMMIT;
