-- migration: 002_agent_governance
-- domain: agent-runtime
-- purpose: versioned agent definitions, tool retirement, per-workspace limits and off switches, fencing of stale workers,
--   sources a draft used, a queue for runs handed to a person, and the run-finished event
-- compatibility: expand
-- recovery: forward-only: disable the agent in ai.agent to stop all runs
-- tenant-impact: high
-- security-review: Phase 13; independent review pending
-- dynamic-sql-reviewed: policies and revokes for two new tables, names fixed in the statement
-- Requires agent-runtime 001. Applied as a superuser.

BEGIN;

-- ---- definitions: what an agent may use, versioned. A run keeps the version it started under. -------------------------------
CREATE TABLE ai.agent_version (
  agent           text        NOT NULL CHECK (agent ~ '^[a-z_]{3,40}$'),
  version         integer     NOT NULL CHECK (version >= 1),
  purpose         text        NOT NULL CHECK (purpose IN ('support_reply')),
  tools           text[]      NOT NULL CHECK (cardinality(tools) BETWEEN 1 AND 20),
  max_steps       smallint    NOT NULL CHECK (max_steps BETWEEN 0 AND 5),                 -- 5 is the system ceiling
  max_duration_ms integer     NOT NULL CHECK (max_duration_ms BETWEEN 1000 AND 120000),   -- as is this
  operator        uuid,       -- empty only for the row this migration writes
  reason          text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (agent, version)
);
CREATE TABLE ai.agent (
  agent      text        PRIMARY KEY,
  version    integer     NOT NULL,
  state      text        NOT NULL CHECK (state IN ('ACTIVE', 'DISABLED')),
  reason     text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  operator   uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (agent, version) REFERENCES ai.agent_version (agent, version)
);
INSERT INTO ai.agent_version (agent, version, purpose, tools, max_steps, max_duration_ms, reason)
VALUES ('support_reply', 1, 'support_reply', ARRAY['customer.context.read', 'knowledge.search', 'reply.propose'], 5, 120000,
        'the first definition, written by the migration');
INSERT INTO ai.agent (agent, version, state, reason) VALUES ('support_reply', 1, 'ACTIVE', 'the first definition, written by the migration');

CREATE TRIGGER operator_write BEFORE INSERT ON ai.agent_version FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER record_change AFTER INSERT ON ai.agent_version FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_rewritten BEFORE UPDATE OR DELETE ON ai.agent_version FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
CREATE TRIGGER operator_write BEFORE INSERT OR UPDATE ON ai.agent FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON ai.agent FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_removed BEFORE DELETE ON ai.agent FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
GRANT SELECT ON ai.agent, ai.agent_version TO mr_app, mr_platform;
GRANT INSERT ON ai.agent_version TO mr_platform;
GRANT INSERT, UPDATE ON ai.agent TO mr_platform;

ALTER TABLE ai.tool_block ADD COLUMN retired boolean NOT NULL DEFAULT false;
CREATE FUNCTION ai.tool_retired_is_final() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF (TG_OP = 'UPDATE' AND OLD.retired AND NOT NEW.retired) OR (NEW.retired AND NOT NEW.blocked) THEN
    RAISE EXCEPTION 'tool: retired is final and stays blocked' USING ERRCODE = '55000';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER retired_is_final BEFORE INSERT OR UPDATE ON ai.tool_block FOR EACH ROW EXECUTE FUNCTION ai.tool_retired_is_final();

-- ---- a workspace's own switches and limits. No row means the defaults. -----------------------------------------------------
CREATE TABLE app.agent_policy (
  tenant_id         uuid        PRIMARY KEY REFERENCES platform.tenant (id),
  enabled           boolean     NOT NULL DEFAULT true,
  disabled_tools    text[]      NOT NULL DEFAULT '{}' CHECK (cardinality(disabled_tools) <= 20),
  max_concurrent    smallint    NOT NULL DEFAULT 2 CHECK (max_concurrent BETWEEN 1 AND 10),
  max_runs_per_hour integer     NOT NULL DEFAULT 30 CHECK (max_runs_per_hour BETWEEN 0 AND 500),
  updated_by        uuid,
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE FUNCTION app.agent_policy_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: agent settings are changed by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('ai.administer');
  NEW.updated_by := app.current_principal();
  NEW.updated_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.agent_policy FOR EACH ROW EXECUTE FUNCTION app.agent_policy_guard();
CREATE TRIGGER record AFTER INSERT OR UPDATE ON app.agent_policy FOR EACH ROW EXECUTE FUNCTION app.ai_record('agent.policy_changed');

-- ---- admission --------------------------------------------------------------------------------------------------------------
ALTER TABLE app.agent_run ADD COLUMN agent text NOT NULL DEFAULT 'support_reply';
ALTER TABLE app.agent_run ADD COLUMN agent_version integer NOT NULL DEFAULT 1;
ALTER TABLE app.agent_run ADD CONSTRAINT agent_run_definition FOREIGN KEY (agent, agent_version) REFERENCES ai.agent_version (agent, version);

CREATE FUNCTION app.agent_run_admission() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  a ai.agent;
  p app.agent_policy;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.agent <> OLD.agent OR NEW.agent_version <> OLD.agent_version THEN
      RAISE EXCEPTION 'run: keeps the definition it started under' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  -- The lock makes the two counts below true for concurrent starts in one workspace.
  PERFORM pg_advisory_xact_lock(hashtextextended('agent_admission:' || NEW.tenant_id::text, 0));
  SELECT * INTO a FROM ai.agent WHERE agent = NEW.agent;
  SELECT * INTO p FROM app.agent_policy WHERE tenant_id = NEW.tenant_id;
  IF a.state IS DISTINCT FROM 'ACTIVE' OR NOT coalesce(p.enabled, true) THEN
    RAISE EXCEPTION 'agent_disabled' USING ERRCODE = '55000';
  END IF;
  IF (SELECT count(*) FROM app.agent_run r WHERE r.tenant_id = NEW.tenant_id
        AND r.state IN ('received', 'planning', 'executing', 'composing')) >= coalesce(p.max_concurrent, 2) THEN
    RAISE EXCEPTION 'agent_busy' USING ERRCODE = '55000';
  END IF;
  IF (SELECT count(*) FROM app.agent_run r WHERE r.tenant_id = NEW.tenant_id AND r.created_at > now() - interval '1 hour')
       >= coalesce(p.max_runs_per_hour, 30) THEN
    RAISE EXCEPTION 'agent_rate_limit' USING ERRCODE = '55000';
  END IF;
  NEW.agent_version := a.version;
  RETURN NEW;
END
$$;
-- named to run before the run's own guard
CREATE TRIGGER admission BEFORE INSERT OR UPDATE ON app.agent_run FOR EACH ROW EXECUTE FUNCTION app.agent_run_admission();

-- ---- fencing: a worker whose run has ended, or been asked to stop, can start nothing and store nothing -----------------------
CREATE FUNCTION app.agent_step_fence() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM 1 FROM app.agent_run r WHERE r.tenant_id = NEW.tenant_id AND r.task_id = NEW.task_id
    AND r.state IN ('executing', 'composing') AND NOT r.cancel_requested FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'run: not running' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER fence BEFORE INSERT ON app.agent_step FOR EACH ROW EXECUTE FUNCTION app.agent_step_fence();

CREATE FUNCTION app.agent_draft_fence() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM 1 FROM app.agent_run r WHERE r.tenant_id = NEW.tenant_id AND r.task_id = NEW.task_id
    AND r.state = 'composing' AND NOT r.cancel_requested FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'run: not running' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER agent_fence BEFORE INSERT ON app.ai_proposal
  FOR EACH ROW WHEN (NEW.kind = 'agent_reply') EXECUTE FUNCTION app.agent_draft_fence();

-- ---- what a draft drew on: it cannot be approved once any of it is withdrawn or replaced -----------------------------------
CREATE TABLE app.agent_run_source (
  tenant_id  uuid NOT NULL,
  task_id    uuid NOT NULL,
  version_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, task_id, version_id),
  FOREIGN KEY (tenant_id, task_id) REFERENCES app.agent_run (tenant_id, task_id)
);
CREATE FUNCTION app.agent_draft_sources_current() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM app.agent_run_source s WHERE s.tenant_id = NEW.tenant_id AND s.task_id = NEW.task_id
             AND NOT EXISTS (SELECT 1 FROM app.knowledge_version v WHERE v.tenant_id = s.tenant_id AND v.id = s.version_id
                             AND v.audience = 'customer' AND app.knowledge_is_current(v))) THEN
    RAISE EXCEPTION 'citation: a cited document is no longer published' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER agent_sources BEFORE UPDATE ON app.ai_proposal
  FOR EACH ROW WHEN (NEW.kind = 'agent_reply' AND NEW.state = 'approved') EXECUTE FUNCTION app.agent_draft_sources_current();

-- ---- handed to a person ------------------------------------------------------------------------------------------------------
CREATE TABLE app.agent_handoff (
  tenant_id   uuid        NOT NULL,
  task_id     uuid        NOT NULL,
  receipt_id  uuid        NOT NULL,
  reason      text        NOT NULL,
  run_state   text        NOT NULL,
  state       text        NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'claimed', 'resolved')),
  claimed_by  uuid,
  resolution  text        CHECK (length(btrim(resolution)) BETWEEN 10 AND 1000),
  created_at  timestamptz NOT NULL DEFAULT now(),
  claimed_at  timestamptz,
  resolved_at timestamptz,
  PRIMARY KEY (tenant_id, task_id),
  FOREIGN KEY (tenant_id, task_id) REFERENCES app.agent_run (tenant_id, task_id)
);
CREATE FUNCTION app.agent_handoff_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF pg_trigger_depth() < 2 THEN
      RAISE EXCEPTION 'handoff: opened only by a run ending' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a handoff is worked by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('ai.review');
  IF NEW.task_id <> OLD.task_id OR NEW.receipt_id <> OLD.receipt_id OR NEW.reason <> OLD.reason OR NEW.run_state <> OLD.run_state THEN
    RAISE EXCEPTION 'handoff: what was handed over is not rewritten' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'open' AND NEW.state = 'claimed' THEN
    NEW.claimed_by := app.current_principal();
    NEW.claimed_at := now();
    NEW.resolution := NULL;
  ELSIF OLD.state = 'claimed' AND NEW.state = 'resolved' THEN
    IF OLD.claimed_by <> app.current_principal() THEN
      PERFORM app.require('ai.administer');
    END IF;
    IF NEW.resolution IS NULL THEN
      RAISE EXCEPTION 'handoff: say what was done' USING ERRCODE = '23514';
    END IF;
    NEW.claimed_by := OLD.claimed_by;
    NEW.resolved_at := now();
  ELSE
    RAISE EXCEPTION 'handoff: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.agent_handoff FOR EACH ROW EXECUTE FUNCTION app.agent_handoff_guard();
CREATE TRIGGER never_removed BEFORE DELETE ON app.agent_handoff FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
CREATE TRIGGER record_new AFTER INSERT ON app.agent_handoff FOR EACH ROW EXECUTE FUNCTION app.ai_record('agent.handoff_opened');
CREATE TRIGGER record AFTER UPDATE ON app.agent_handoff FOR EACH ROW EXECUTE FUNCTION app.ai_record('agent.handoff_changed');

CREATE FUNCTION app.agent_run_hands_off() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO app.agent_handoff (tenant_id, task_id, receipt_id, reason, run_state)
  VALUES (NEW.tenant_id, NEW.task_id, NEW.receipt_id, NEW.reason, NEW.state)
  ON CONFLICT (tenant_id, task_id) DO NOTHING;
  RETURN NULL;
END
$$;
CREATE TRIGGER hands_off AFTER UPDATE OF state ON app.agent_run
  FOR EACH ROW WHEN (NEW.state IN ('handed_off', 'failed', 'timed_out', 'requires_review') AND OLD.state <> NEW.state)
  EXECUTE FUNCTION app.agent_run_hands_off();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['agent_policy', 'agent_run_source', 'agent_handoff'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant())', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
  END LOOP;
END $$;
GRANT SELECT, INSERT, UPDATE ON app.agent_policy, app.agent_handoff TO mr_app;
GRANT SELECT, INSERT ON app.agent_run_source TO mr_app;

INSERT INTO events.event_type (type, version, owner, category, classification, publisher_role)
VALUES ('agent.run_finished', 1, 'agent-runtime', 'domain', 'internal', 'mr_app');

COMMIT;
