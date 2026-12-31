-- migration: 001_workflow
-- domain: workflow
-- purpose: Phase 17. A workspace's versioned list of steps (action, approval, wait) and the runs of it: a state machine held
--   in the database, moved by a background runner, stopped by a person.
-- compatibility: expand
-- recovery: forward-only: set ai.workflow_switch to DISABLED
-- tenant-impact: high
-- security-review: Phase 17; independent review pending
-- dynamic-sql-reviewed: policies and revokes for three new tables, names fixed in the statement
-- index-lock-ack: the index is on a table created in this migration and still empty
-- Requires approval 002. Applied as a superuser.

BEGIN;

CREATE TABLE ai.workflow_switch (
  id         boolean     PRIMARY KEY DEFAULT true CHECK (id),
  state      text        NOT NULL CHECK (state IN ('ACTIVE', 'DISABLED')),
  reason     text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  operator   uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO ai.workflow_switch (state, reason) VALUES ('DISABLED', 'off until an operator enables it');
CREATE TRIGGER operator_write BEFORE INSERT OR UPDATE ON ai.workflow_switch FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON ai.workflow_switch FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_removed BEFORE DELETE ON ai.workflow_switch FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
GRANT SELECT ON ai.workflow_switch TO mr_app, mr_platform;
GRANT UPDATE (state, reason, operator, updated_at) ON ai.workflow_switch TO mr_platform;

CREATE FUNCTION app.workflow_steps_valid(p_steps jsonb) RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = pg_catalog
AS $$
DECLARE
  s jsonb;
BEGIN
  IF jsonb_typeof(p_steps) <> 'array' OR jsonb_array_length(p_steps) NOT BETWEEN 1 AND 20 THEN
    RETURN false;
  END IF;
  FOR s IN SELECT e.value FROM jsonb_array_elements(p_steps) e LOOP
    IF jsonb_typeof(s) <> 'object' THEN
      RETURN false;
    END IF;
    IF s ->> 'kind' = 'action' THEN
      IF s - ARRAY['kind', 'operation'] <> '{}'::jsonb
         OR NOT EXISTS (SELECT 1 FROM ai.operation_type t WHERE t.operation = s ->> 'operation') THEN
        RETURN false;
      END IF;
    ELSIF s ->> 'kind' = 'approval' THEN
      IF s - ARRAY['kind', 'approvals', 'expiresMinutes'] <> '{}'::jsonb
         OR coalesce(s ->> 'approvals', '') !~ '^[1-5]$' OR coalesce(s ->> 'expiresMinutes', '') !~ '^[1-9][0-9]{0,4}$' THEN
        RETURN false;
      END IF;
      IF (s ->> 'expiresMinutes')::integer > 43200 THEN
        RETURN false;
      END IF;
    ELSIF s ->> 'kind' = 'wait' THEN
      IF s - ARRAY['kind', 'minutes'] <> '{}'::jsonb OR coalesce(s ->> 'minutes', '') !~ '^[1-9][0-9]{0,4}$' THEN
        RETURN false;
      END IF;
      IF (s ->> 'minutes')::integer > 43200 THEN
        RETURN false;
      END IF;
    ELSE
      RETURN false;
    END IF;
  END LOOP;
  RETURN true;
END
$$;

CREATE TABLE app.workflow_definition (
  tenant_id  uuid        NOT NULL REFERENCES platform.tenant (id),
  name       text        NOT NULL CHECK (name ~ '^[a-z][a-z0-9_-]{1,59}$'),
  version    integer     NOT NULL,
  steps      jsonb       NOT NULL,
  reason     text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  created_by uuid        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, name, version)
);
CREATE FUNCTION app.workflow_definition_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'workflow: a version is never edited or removed' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a workflow is defined by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('policy.manage');
  IF NOT app.workflow_steps_valid(NEW.steps) THEN
    RAISE EXCEPTION 'workflow: the steps are not valid' USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('workflow:' || NEW.tenant_id::text || ':' || NEW.name, 0));
  NEW.version := 1 + coalesce((SELECT max(d.version) FROM app.workflow_definition d WHERE d.tenant_id = NEW.tenant_id AND d.name = NEW.name), 0);
  NEW.created_by := app.current_principal();
  NEW.created_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.workflow_definition
  FOR EACH ROW EXECUTE FUNCTION app.workflow_definition_guard();

CREATE TABLE app.workflow_run (
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  name         text        NOT NULL,
  version      integer     NOT NULL,
  steps        jsonb       NOT NULL,
  payload      jsonb,      -- arguments of each action step, keyed by step number from 0; NULL once erased
  state        text        NOT NULL CHECK (state IN ('running', 'waiting_action', 'waiting_approval', 'waiting_time',
                             'needs_attention', 'succeeded', 'failed', 'cancelled')),
  current_step integer     NOT NULL DEFAULT 0,
  resume_at    timestamptz, -- the end of a wait, or the deadline of an approval step
  outcome_code text        CHECK (outcome_code ~ '^[a-z0-9_]{1,40}$'),
  started_by   uuid        NOT NULL,
  reason       text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  created_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, name, version) REFERENCES app.workflow_definition (tenant_id, name, version)
);
CREATE INDEX workflow_queue ON app.workflow_run (state, resume_at) WHERE state NOT IN ('succeeded', 'failed', 'cancelled');

CREATE TABLE app.workflow_history (
  tenant_id uuid        NOT NULL,
  seq       bigint      GENERATED ALWAYS AS IDENTITY,
  run_id    uuid        NOT NULL,
  step      integer     NOT NULL,
  state     text        NOT NULL,
  code      text,
  at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq),
  FOREIGN KEY (tenant_id, run_id) REFERENCES app.workflow_run (tenant_id, id)
);

CREATE FUNCTION app.workflow_run_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who   uuid := app.current_principal();
  d     app.workflow_definition;
  s     jsonb;
  i     integer;
  n     integer;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF who IS NULL THEN
      RAISE EXCEPTION 'authorization denied: a workflow is started by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require('action.request');
    IF (SELECT w.state FROM ai.workflow_switch w) IS DISTINCT FROM 'ACTIVE' THEN
      RAISE EXCEPTION 'workflow: workflows are switched off on this platform' USING ERRCODE = '55000';
    END IF;
    SELECT * INTO d FROM app.workflow_definition x WHERE x.tenant_id = NEW.tenant_id AND x.name = NEW.name ORDER BY x.version DESC LIMIT 1;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'no such workflow' USING ERRCODE = '55000';
    END IF;
    IF NEW.payload IS NULL OR jsonb_typeof(NEW.payload) <> 'object' THEN
      RAISE EXCEPTION 'workflow: give the arguments of each action step' USING ERRCODE = '23514';
    END IF;
    n := 0;
    FOR i IN 0 .. jsonb_array_length(d.steps) - 1 LOOP
      s := d.steps -> i;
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
    NEW.version := d.version;
    NEW.steps := d.steps;
    NEW.state := 'running';
    NEW.current_step := 0;
    NEW.resume_at := NULL;
    NEW.outcome_code := NULL;
    NEW.started_by := who;
    NEW.created_at := now();
    NEW.finished_at := NULL;
    RETURN NEW;
  END IF;

  IF (NEW.name, NEW.version, NEW.steps, NEW.started_by, NEW.reason, NEW.created_at)
     IS DISTINCT FROM (OLD.name, OLD.version, OLD.steps, OLD.started_by, OLD.reason, OLD.created_at) THEN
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
    RAISE EXCEPTION 'authorization denied: a run is moved by the runner' USING ERRCODE = '42501';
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
    ELSE
      RAISE EXCEPTION 'workflow: that is not the next step' USING ERRCODE = '55000';
    END IF;
  ELSIF NEW.state = 'running' AND NEW.current_step = OLD.current_step + 1 THEN
    IF NOT coalesce(
         (OLD.state = 'waiting_time' AND OLD.resume_at <= now())
      OR (OLD.state = 'waiting_approval'
          AND (SELECT count(*) FROM app.workflow_approval a WHERE a.tenant_id = OLD.tenant_id AND a.run_id = OLD.id
               AND a.step = OLD.current_step AND a.decision = 'approved') >= (s ->> 'approvals')::integer
          AND NOT EXISTS (SELECT 1 FROM app.workflow_approval a WHERE a.tenant_id = OLD.tenant_id AND a.run_id = OLD.id
               AND a.step = OLD.current_step AND a.decision = 'rejected'))
      OR (OLD.state IN ('waiting_action', 'needs_attention') AND EXISTS (SELECT 1 FROM app.operation o WHERE o.tenant_id = OLD.tenant_id
               AND o.workflow_run_id = OLD.id AND o.workflow_step = OLD.current_step AND o.state = 'succeeded')), false) THEN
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
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.workflow_run FOR EACH ROW EXECUTE FUNCTION app.workflow_run_guard();

CREATE FUNCTION app.workflow_run_recorded() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.state = OLD.state AND NEW.current_step = OLD.current_step THEN
      RETURN NULL;
    END IF;
  END IF;
  INSERT INTO app.workflow_history (tenant_id, run_id, step, state, code)
  VALUES (NEW.tenant_id, NEW.id, NEW.current_step, NEW.state, NEW.outcome_code);
  -- A cancelled or failed run takes back what has not left. What is already being sent is recorded as it turns out.
  IF NEW.state = 'cancelled' THEN
    UPDATE app.operation SET state = 'cancelled' WHERE tenant_id = NEW.tenant_id AND workflow_run_id = NEW.id
      AND state IN ('awaiting_approval', 'approved');
    UPDATE app.operation SET state = 'unknown' WHERE tenant_id = NEW.tenant_id AND workflow_run_id = NEW.id AND state = 'retrying';
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER recorded AFTER INSERT OR UPDATE ON app.workflow_run FOR EACH ROW EXECUTE FUNCTION app.workflow_run_recorded();
CREATE TRIGGER never_removed BEFORE DELETE ON app.workflow_run FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
CREATE TRIGGER record_new AFTER INSERT ON app.workflow_run FOR EACH ROW EXECUTE FUNCTION app.ai_record('workflow.started');
CREATE TRIGGER record AFTER UPDATE ON app.workflow_run FOR EACH ROW EXECUTE FUNCTION app.ai_record('workflow.changed');

CREATE FUNCTION app.workflow_history_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP <> 'INSERT' OR pg_trigger_depth() < 2 THEN
    RAISE EXCEPTION 'workflow: history is written by the run itself' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.workflow_history FOR EACH ROW EXECUTE FUNCTION app.workflow_history_guard();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['workflow_definition', 'workflow_run', 'workflow_history'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
END $$;
CREATE POLICY queue_discovery ON app.workflow_run FOR SELECT TO mr_maintenance USING (true);
GRANT SELECT, INSERT ON app.workflow_definition, app.workflow_history TO mr_app;
GRANT SELECT, INSERT, UPDATE ON app.workflow_run TO mr_app;
GRANT SELECT (tenant_id, state, resume_at) ON app.workflow_run TO mr_maintenance;

COMMIT;
