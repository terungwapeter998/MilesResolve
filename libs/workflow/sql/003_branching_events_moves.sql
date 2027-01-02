-- migration: 003_branching_events_moves
-- domain: workflow
-- purpose: Phase 17. A step that waits for a business event; a branch on a decision, another path for a declined task and an
--   end step; several tasks and signals awaited together; an event when a run ends; and moving a suspended run to a newer
--   version. Existing definitions and runs behave as before.
-- compatibility: expand
-- recovery: forward-only: set ai.workflow_switch to DISABLED to stop the runner. The replaced functions keep every move the
--   earlier ones allowed.
-- tenant-impact: high
-- index-lock-ack: the index on app.event is built while the table is small; the one on app.workflow_task replaces a narrower one
-- security-review: Phase 17; independent review pending
-- dynamic-sql-reviewed: none
-- Requires workflow 002, events 001, retention 001, customer 001 (mr_app publishes). Applied as a superuser.

BEGIN;

INSERT INTO events.event_type (type, version, owner, category, classification, publisher_role)
VALUES ('workflow.run_finished', 1, 'workflow', 'domain', 'internal', 'mr_app');

-- ---- steps -------------------------------------------------------------------------------------------------------------------
-- A jump only goes forward, so a run always ends. A target equal to the number of steps means "finish".
CREATE OR REPLACE FUNCTION app.workflow_steps_valid(p_steps jsonb) RETURNS boolean LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  s       jsonb;
  i       integer;
  n       integer;
  kind    text;
  jump    text;
  allowed text[];
  tasks   jsonb;
  signals jsonb;
BEGIN
  IF jsonb_typeof(p_steps) <> 'array' OR jsonb_array_length(p_steps) NOT BETWEEN 1 AND 20 THEN
    RETURN false;
  END IF;
  n := jsonb_array_length(p_steps);
  FOR i IN 0 .. n - 1 LOOP
    s := p_steps -> i;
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
      WHEN 'task' THEN ARRAY['kind', 'title', 'timeoutMinutes', 'onTimeout', 'onDeclined']
      WHEN 'event' THEN ARRAY['kind', 'eventType', 'timeoutMinutes', 'onTimeout']
      WHEN 'branch' THEN ARRAY['kind', 'decisionType', 'when', 'to', 'timeoutMinutes']
      WHEN 'parallel' THEN ARRAY['kind', 'tasks', 'signals', 'timeoutMinutes', 'onTimeout']
      WHEN 'end' THEN ARRAY['kind'] END;
    IF allowed IS NULL OR s - allowed <> '{}'::jsonb THEN
      RETURN false;
    END IF;

    jump := CASE kind WHEN 'branch' THEN coalesce(s ->> 'to', '') WHEN 'task' THEN s ->> 'onDeclined' END;
    IF jump IS NOT NULL THEN
      IF jump !~ '^[0-9]{1,2}$' THEN
        RETURN false;
      END IF;
      IF jump::integer <= i OR jump::integer > n THEN
        RETURN false;
      END IF;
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
    ELSIF kind <> 'end' THEN
      -- every other wait has a deadline
      IF coalesce(s ->> 'timeoutMinutes', '') !~ '^[1-9][0-9]{0,4}$' OR (s ->> 'timeoutMinutes')::integer > 43200 THEN
        RETURN false;
      END IF;
      IF kind IN ('decision', 'branch') AND coalesce(s ->> 'decisionType', '') !~ '^[a-z][a-z0-9_.-]{2,79}$' THEN
        RETURN false;
      END IF;
      IF kind = 'branch' AND coalesce(s ->> 'when', '') NOT IN ('approved', 'rejected') THEN
        RETURN false;
      END IF;
      IF kind = 'signal' AND coalesce(s ->> 'signal', '') !~ '^[a-z][a-z0-9_]{1,59}$' THEN
        RETURN false;
      END IF;
      IF kind = 'task' AND length(btrim(coalesce(s ->> 'title', ''))) NOT BETWEEN 3 AND 200 THEN
        RETURN false;
      END IF;
      IF kind = 'event' AND NOT EXISTS (SELECT 1 FROM events.event_type t WHERE t.type = s ->> 'eventType') THEN
        RETURN false;
      END IF;
      IF kind = 'parallel' THEN
        tasks := coalesce(s -> 'tasks', '[]');
        signals := coalesce(s -> 'signals', '[]');
        IF jsonb_typeof(tasks) <> 'array' OR jsonb_typeof(signals) <> 'array' THEN
          RETURN false;
        END IF;
        IF jsonb_array_length(tasks) + jsonb_array_length(signals) NOT BETWEEN 2 AND 8
           OR EXISTS (SELECT 1 FROM jsonb_array_elements(tasks) e
                      WHERE jsonb_typeof(e.value) <> 'string' OR length(btrim(e.value #>> '{}')) NOT BETWEEN 3 AND 200)
           OR EXISTS (SELECT 1 FROM jsonb_array_elements(signals) e
                      WHERE jsonb_typeof(e.value) <> 'string' OR (e.value #>> '{}') !~ '^[a-z][a-z0-9_]{1,59}$')
           OR (SELECT count(DISTINCT e.value) <> count(*) FROM jsonb_array_elements(signals) e) THEN
          RETURN false;
        END IF;
      END IF;
      IF kind IN ('signal', 'task', 'event', 'parallel') AND coalesce(s ->> 'onTimeout', '') NOT IN ('fail', 'continue') THEN
        RETURN false;
      END IF;
    END IF;
  END LOOP;
  RETURN true;
END
$$;

-- ---- runs ------------------------------------------------------------------------------------------------------------------
ALTER TABLE app.workflow_run
  ADD COLUMN subject_id      uuid,                         -- what the run is about: event steps wait for events about it
  ADD COLUMN consumed_events uuid[] NOT NULL DEFAULT '{}'; -- one event finishes one step only
ALTER TABLE app.workflow_run DROP CONSTRAINT workflow_run_state_check;
ALTER TABLE app.workflow_run ADD CONSTRAINT workflow_run_state_check CHECK (state IN ('running', 'waiting_action',
  'waiting_approval', 'waiting_time', 'waiting_decision', 'waiting_signal', 'waiting_task', 'waiting_event', 'waiting_branch',
  'waiting_parallel', 'needs_attention', 'succeeded', 'failed', 'cancelled')) NOT VALID;
ALTER TABLE app.workflow_run VALIDATE CONSTRAINT workflow_run_state_check;

CREATE INDEX event_about ON app.event (tenant_id, aggregate_id, type);

-- A parallel step has several tasks.
ALTER TABLE app.workflow_task ADD COLUMN item integer NOT NULL DEFAULT 0;
ALTER TABLE app.workflow_task DROP CONSTRAINT workflow_task_tenant_id_run_id_step_key;
ALTER TABLE app.workflow_task ADD CONSTRAINT workflow_task_step_item_key UNIQUE (tenant_id, run_id, step, item);

CREATE OR REPLACE FUNCTION app.workflow_run_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who     uuid := app.current_principal();
  d       app.workflow_definition;
  orig    app.workflow_run;
  plan    jsonb;
  s       jsonb;
  i       integer;
  n       integer;
  target  integer; -- the step the run may go to now; NULL while the current one is not finished
  matched uuid;
  outcome text;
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
      -- The same goes for an earlier undo that failed part way.
      IF EXISTS (SELECT 1 FROM app.operation o JOIN app.workflow_run c ON c.tenant_id = o.tenant_id AND c.id = o.workflow_run_id
           WHERE c.tenant_id = orig.tenant_id AND c.compensates = orig.id
             AND o.state IN ('awaiting_approval', 'approved', 'executing', 'retrying', 'unknown')) THEN
        RAISE EXCEPTION 'workflow: settle the earlier undo''s open and unknown actions first' USING ERRCODE = '55000';
      END IF;
      -- What an earlier undo already reversed is not sent again: a second refund of the same thing is not an undo.
      WITH done_before AS (
        SELECT o.operation, count(*) AS n FROM app.operation o
        JOIN app.workflow_run c ON c.tenant_id = o.tenant_id AND c.id = o.workflow_run_id
        WHERE c.tenant_id = orig.tenant_id AND c.compensates = orig.id AND o.state = 'succeeded' GROUP BY o.operation),
      wanted AS (
        SELECT e.value ->> 'compensate' AS operation, e.ordinality,
               row_number() OVER (PARTITION BY e.value ->> 'compensate' ORDER BY e.ordinality DESC) AS nth
        FROM jsonb_array_elements(orig.steps) WITH ORDINALITY e
        WHERE e.value ? 'compensate' AND EXISTS (SELECT 1 FROM app.operation o WHERE o.tenant_id = orig.tenant_id
              AND o.workflow_run_id = orig.id AND o.workflow_step = e.ordinality - 1 AND o.state = 'succeeded'))
      SELECT jsonb_agg(jsonb_build_object('kind', 'action', 'operation', w.operation) ORDER BY w.ordinality DESC)
        INTO plan FROM wanted w LEFT JOIN done_before d ON d.operation = w.operation
        WHERE w.nth > coalesce(d.n, 0);
      IF plan IS NULL THEN
        RAISE EXCEPTION 'workflow: nothing that was done declares how to undo it' USING ERRCODE = '55000';
      END IF;
      NEW.name := orig.name;
      NEW.version := orig.version;
    END IF;
    IF NEW.payload IS NULL OR jsonb_typeof(NEW.payload) <> 'object' THEN
      RAISE EXCEPTION 'workflow: give the arguments of each action step' USING ERRCODE = '23514';
    END IF;
    -- A step that a branch may skip still needs its arguments: which way the run goes is not known yet.
    n := 0;
    FOR i IN 0 .. jsonb_array_length(plan) - 1 LOOP
      s := plan -> i;
      IF s ->> 'kind' = 'action' THEN
        n := n + 1;
        IF NOT EXISTS (SELECT 1 FROM ai.operation_type t WHERE t.operation = s ->> 'operation'
                       AND app.operation_arguments_valid(t.fields, NEW.payload -> (i::text))) THEN
          RAISE EXCEPTION 'workflow: the arguments of step % do not fit its type', i USING ERRCODE = '23514';
        END IF;
      ELSIF s ->> 'kind' = 'event' AND NEW.subject_id IS NULL THEN
        RAISE EXCEPTION 'workflow: say what the run is about, so that its events can be told apart' USING ERRCODE = '23514';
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
    NEW.consumed_events := '{}';
    RETURN NEW;
  END IF;

  -- Moving to a newer version. What has happened, and what is being waited for, must read the same in both.
  IF NEW.version <> OLD.version THEN
    IF who IS NULL THEN
      RAISE EXCEPTION 'authorization denied: a run is moved to another version by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require('workflow.operate');
    PERFORM app.require('policy.manage');
    IF OLD.suspended_at IS NULL OR OLD.state IN ('succeeded', 'failed', 'cancelled') OR OLD.compensates IS NOT NULL THEN
      RAISE EXCEPTION 'workflow: suspend an open run before moving it' USING ERRCODE = '55000';
    END IF;
    SELECT x.* INTO d FROM app.workflow_definition x WHERE x.tenant_id = OLD.tenant_id AND x.name = OLD.name
      AND x.version = NEW.version AND NOT EXISTS (SELECT 1 FROM app.workflow_version_state v WHERE v.tenant_id = x.tenant_id
          AND v.name = x.name AND v.version = x.version AND v.state <> 'active');
    IF NOT FOUND OR NEW.version < OLD.version THEN
      RAISE EXCEPTION 'workflow: that is not a newer active version' USING ERRCODE = '55000';
    END IF;
    IF who IN (OLD.started_by, d.created_by) THEN
      RAISE EXCEPTION 'authorization denied: someone other than the starter and the version''s author moves a run' USING ERRCODE = '42501';
    END IF;
    n := OLD.current_step + CASE WHEN OLD.state = 'running' THEN 0 ELSE 1 END;
    FOR i IN 0 .. n - 1 LOOP
      IF (OLD.steps -> i) IS DISTINCT FROM (d.steps -> i) THEN
        RAISE EXCEPTION 'workflow: the new version changes step %, which the run has reached', i USING ERRCODE = '55000';
      END IF;
    END LOOP;
    n := 0;
    FOR i IN 0 .. jsonb_array_length(d.steps) - 1 LOOP
      s := d.steps -> i;
      IF s ->> 'kind' = 'action' THEN
        n := n + 1;
        IF NOT EXISTS (SELECT 1 FROM ai.operation_type t WHERE t.operation = s ->> 'operation'
                       AND app.operation_arguments_valid(t.fields, OLD.payload -> (i::text))) THEN
          RAISE EXCEPTION 'workflow: the run has no arguments that fit step % of the new version', i USING ERRCODE = '23514';
        END IF;
      ELSIF s ->> 'kind' = 'event' AND OLD.subject_id IS NULL THEN
        RAISE EXCEPTION 'workflow: the run does not say what it is about' USING ERRCODE = '23514';
      END IF;
    END LOOP;
    IF (SELECT count(*) FROM jsonb_object_keys(OLD.payload)) <> n THEN
      RAISE EXCEPTION 'workflow: the new version has other action steps than the run has arguments for' USING ERRCODE = '23514';
    END IF;
    -- only the version and its steps change
    OLD.version := d.version;
    OLD.steps := d.steps;
    RETURN OLD;
  END IF;

  IF (NEW.name, NEW.steps, NEW.started_by, NEW.reason, NEW.created_at, NEW.start_key, NEW.deadline_at, NEW.compensates, NEW.subject_id)
     IS DISTINCT FROM
     (OLD.name, OLD.steps, OLD.started_by, OLD.reason, OLD.created_at, OLD.start_key, OLD.deadline_at, OLD.compensates, OLD.subject_id) THEN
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
  NEW.consumed_events := OLD.consumed_events;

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
    IF NEW.state = 'succeeded' AND (s IS NULL OR s ->> 'kind' = 'end') THEN
      NEW.finished_at := now();
    ELSIF NEW.state = 'waiting_action' AND s ->> 'kind' = 'action' THEN
      NEW.resume_at := NULL;
    ELSIF NEW.state = 'waiting_approval' AND s ->> 'kind' = 'approval' THEN
      NEW.resume_at := now() + make_interval(mins => (s ->> 'expiresMinutes')::integer);
    ELSIF NEW.state = 'waiting_time' AND s ->> 'kind' = 'wait' THEN
      NEW.resume_at := now() + make_interval(mins => (s ->> 'minutes')::integer);
    ELSIF NEW.state = 'waiting_' || (s ->> 'kind') AND s ->> 'kind' IN ('decision', 'signal', 'task', 'event', 'branch', 'parallel') THEN
      NEW.resume_at := now() + make_interval(mins => (s ->> 'timeoutMinutes')::integer);
    ELSE
      RAISE EXCEPTION 'workflow: that is not the next step' USING ERRCODE = '55000';
    END IF;
  ELSIF NEW.state = 'running' AND NEW.current_step > OLD.current_step THEN
    IF OLD.state = 'waiting_time' THEN
      IF OLD.resume_at <= now() THEN target := OLD.current_step + 1; END IF;
    ELSIF OLD.state = 'waiting_approval' THEN
      IF (SELECT count(*) FROM app.workflow_approval a WHERE a.tenant_id = OLD.tenant_id AND a.run_id = OLD.id
            AND a.step = OLD.current_step AND a.decision = 'approved'
            AND app.authz_holds(a.decided_by, 'action.approve')) >= (s ->> 'approvals')::integer -- someone since removed no longer counts
         AND NOT EXISTS (SELECT 1 FROM app.workflow_approval a WHERE a.tenant_id = OLD.tenant_id AND a.run_id = OLD.id
            AND a.step = OLD.current_step AND a.decision = 'rejected') THEN
        target := OLD.current_step + 1;
      END IF;
    ELSIF OLD.state IN ('waiting_action', 'needs_attention') THEN
      IF EXISTS (SELECT 1 FROM app.operation o WHERE o.tenant_id = OLD.tenant_id AND o.workflow_run_id = OLD.id
           AND o.workflow_step = OLD.current_step AND o.state = 'succeeded') THEN
        target := OLD.current_step + 1;
      END IF;
    ELSIF OLD.state IN ('waiting_decision', 'waiting_branch') THEN
      -- the latest decision about this run, of this type: Phase 15 decides, the run only reads
      SELECT CASE WHEN x.outcome IN ('APPROVED_BY_POLICY', 'CONDITIONALLY_ELIGIBLE') THEN 'approved'
                  WHEN x.outcome = 'REJECTED_BY_POLICY' THEN 'rejected' END
        INTO outcome FROM app.decision_record x WHERE x.tenant_id = OLD.tenant_id AND x.subject_type = 'workflow_run'
          AND x.subject_id = OLD.id::text AND x.decision_type = s ->> 'decisionType'
          -- asked a second time, it is asked afresh: the answer that satisfied an earlier step was about earlier facts
          AND (NOT EXISTS (SELECT 1 FROM jsonb_array_elements(OLD.steps) WITH ORDINALITY e
                           WHERE e.ordinality - 1 < OLD.current_step AND e.value ->> 'decisionType' = s ->> 'decisionType')
               OR x.evaluated_at > (SELECT max(h.at) FROM app.workflow_history h WHERE h.tenant_id = OLD.tenant_id
                                    AND h.run_id = OLD.id AND h.step = OLD.current_step AND h.state = OLD.state))
        ORDER BY x.evaluated_at DESC LIMIT 1;
      IF OLD.state = 'waiting_decision' THEN
        IF outcome = 'approved' THEN target := OLD.current_step + 1; END IF;
      ELSIF outcome IS NOT NULL THEN
        target := CASE WHEN outcome = s ->> 'when' THEN (s ->> 'to')::integer ELSE OLD.current_step + 1 END;
      END IF;
    ELSIF OLD.state = 'waiting_signal' THEN
      IF EXISTS (SELECT 1 FROM app.workflow_signal g WHERE g.tenant_id = OLD.tenant_id AND g.run_id = OLD.id
           AND g.name = s ->> 'signal' AND g.consumed_step IS NULL)
         OR (OLD.resume_at <= now() AND s ->> 'onTimeout' = 'continue') THEN
        target := OLD.current_step + 1;
      END IF;
    ELSIF OLD.state = 'waiting_task' THEN
      SELECT t.outcome INTO outcome FROM app.workflow_task t WHERE t.tenant_id = OLD.tenant_id AND t.run_id = OLD.id
        AND t.step = OLD.current_step AND t.state = 'completed';
      IF outcome = 'done' THEN
        target := OLD.current_step + 1;
      ELSIF outcome = 'declined' THEN
        target := (s ->> 'onDeclined')::integer; -- NULL when the step names no other path
      ELSIF OLD.resume_at <= now() AND s ->> 'onTimeout' = 'continue' THEN
        target := OLD.current_step + 1;
      END IF;
    ELSIF OLD.state = 'waiting_event' THEN
      SELECT e.id INTO matched FROM app.event e WHERE e.tenant_id = OLD.tenant_id AND e.type = s ->> 'eventType'
        AND e.aggregate_id = OLD.subject_id AND e.recorded_at >= OLD.created_at AND e.id <> ALL (OLD.consumed_events)
        ORDER BY e.seq LIMIT 1;
      IF matched IS NOT NULL THEN
        NEW.consumed_events := OLD.consumed_events || matched;
        target := OLD.current_step + 1;
      ELSIF OLD.resume_at <= now() AND s ->> 'onTimeout' = 'continue' THEN
        target := OLD.current_step + 1;
      END IF;
    ELSIF OLD.state = 'waiting_parallel' THEN
      IF NOT EXISTS (SELECT 1 FROM app.workflow_task t WHERE t.tenant_id = OLD.tenant_id AND t.run_id = OLD.id
              AND t.step = OLD.current_step AND t.outcome = 'declined')
         AND ((NOT EXISTS (SELECT 1 FROM app.workflow_task t WHERE t.tenant_id = OLD.tenant_id AND t.run_id = OLD.id
                  AND t.step = OLD.current_step AND t.outcome IS DISTINCT FROM 'done')
               AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text(coalesce(s -> 'signals', '[]')) w
                  WHERE NOT EXISTS (SELECT 1 FROM app.workflow_signal g WHERE g.tenant_id = OLD.tenant_id AND g.run_id = OLD.id
                                    AND g.name = w.value AND g.consumed_step IS NULL)))
              OR (OLD.resume_at <= now() AND s ->> 'onTimeout' = 'continue')) THEN
        target := OLD.current_step + 1;
      END IF;
    END IF;
    IF target IS NULL OR NEW.current_step <> target THEN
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
    IF NEW.version <> OLD.version THEN
      INSERT INTO app.workflow_history (tenant_id, run_id, step, state, code)
      VALUES (NEW.tenant_id, NEW.id, NEW.current_step, NEW.state, 'moved_to_version_' || NEW.version);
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
  ELSIF NEW.state = 'waiting_parallel' THEN
    INSERT INTO app.workflow_task (tenant_id, run_id, step, item, title, due_at)
    SELECT NEW.tenant_id, NEW.id, NEW.current_step, w.ordinality - 1, w.value, NEW.resume_at
    FROM jsonb_array_elements_text(coalesce(s -> 'tasks', '[]')) WITH ORDINALITY w;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.current_step > OLD.current_step THEN
      s := OLD.steps -> OLD.current_step;
      IF OLD.state IN ('waiting_signal', 'waiting_parallel') THEN
        -- the earliest signal of each name the step waited for is used up
        UPDATE app.workflow_signal SET consumed_step = OLD.current_step WHERE tenant_id = NEW.tenant_id AND id IN
          (SELECT DISTINCT ON (g.name) g.id FROM app.workflow_signal g WHERE g.tenant_id = NEW.tenant_id AND g.run_id = NEW.id
             AND g.consumed_step IS NULL
             AND (g.name = s ->> 'signal' OR coalesce(s -> 'signals', '[]') ? g.name)
           ORDER BY g.name, g.received_at);
      END IF;
      IF OLD.state IN ('waiting_task', 'waiting_parallel') THEN
        UPDATE app.workflow_task SET state = 'expired' WHERE tenant_id = NEW.tenant_id AND run_id = NEW.id
          AND step = OLD.current_step AND state IN ('open', 'claimed');
      END IF;
    END IF;
    -- It moved: earlier failures to move it are over.
    UPDATE app.workflow_fault SET failures = 0, quarantined = false WHERE tenant_id = NEW.tenant_id AND run_id = NEW.id;
  END IF;
  IF NEW.state IN ('succeeded', 'failed', 'cancelled') THEN
    UPDATE app.workflow_task SET state = 'cancelled' WHERE tenant_id = NEW.tenant_id AND run_id = NEW.id
      AND state IN ('open', 'claimed');
    -- Published with the ending itself, whoever ended it, so neither can happen without the other. No arguments are in it.
    INSERT INTO app.event (tenant_id, type, version, aggregate_type, aggregate_id, correlation_id, occurred_at, data)
    VALUES (NEW.tenant_id, 'workflow.run_finished', 1, 'workflow_run', NEW.id, NEW.id, now(),
      jsonb_build_object('runId', NEW.id, 'state', NEW.state, 'code', coalesce(NEW.outcome_code, '')));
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

-- ---- signals and tasks: the same rules, knowing about parallel steps --------------------------------------------------------
CREATE OR REPLACE FUNCTION app.workflow_signal_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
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
       AND r.id = NEW.run_id AND r.state NOT IN ('succeeded', 'failed', 'cancelled')
       AND (e.value ->> 'signal' = NEW.name OR coalesce(e.value -> 'signals', '[]') ? NEW.name)) THEN
    RAISE EXCEPTION 'signal: no open run waits for that' USING ERRCODE = '55000';
  END IF;
  NEW.sent_by := app.current_principal();
  NEW.received_at := now();
  NEW.consumed_step := NULL;
  RETURN NEW;
END
$$;

CREATE OR REPLACE FUNCTION app.workflow_task_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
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
  IF (NEW.run_id, NEW.step, NEW.item, NEW.title, NEW.due_at, NEW.created_at)
     IS DISTINCT FROM (OLD.run_id, OLD.step, OLD.item, OLD.title, OLD.due_at, OLD.created_at) OR OLD.state NOT IN ('open', 'claimed') THEN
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

COMMIT;
