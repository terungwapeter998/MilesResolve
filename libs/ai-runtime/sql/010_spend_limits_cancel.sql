-- migration: 010_spend_limits_cancel
-- domain: BC-07 ai-runtime
-- purpose: platform, provider and model spend limits; request counts per provider; invoice comparisons and usage
--   corrections; cancelling a queued task; which route, prompt and call each attempt was
-- compatibility: expand
-- recovery: reversible: drop the triggers app.ai_attempt.spend and ai.usage_correction.spend to stop counting and
--   enforcing; restore app.ai_task_guard from 002 and app.ai_task_transition from 008
-- tenant-impact: high
-- security-review: two SECURITY DEFINER trigger functions owned by a new NOLOGIN role (mr_meter); independent review pending
-- Requires ai-runtime 009. Applied as a superuser. Counting starts when this is applied: earlier requests are not back-filled.

BEGIN;

-- Running totals, so that a limit over all workspaces needs no query that reads across them.
CREATE TABLE ai.spend (
  scope  text    NOT NULL CHECK (scope ~ '^(platform|provider:[a-z]{2,20}|model:.{1,120})$'),
  month  date    NOT NULL,
  micros bigint  NOT NULL DEFAULT 0 CHECK (micros >= 0),
  PRIMARY KEY (scope, month)
);
CREATE TABLE ai.provider_hour (
  provider text        NOT NULL,
  hour     timestamptz NOT NULL,
  outcome  text        NOT NULL,
  requests integer     NOT NULL DEFAULT 0,
  PRIMARY KEY (provider, hour, outcome)
);
-- NULL is "no limit". A limit is changed, never deleted.
CREATE TABLE ai.spend_limit (
  scope          text        PRIMARY KEY CHECK (scope ~ '^(platform|provider:[a-z]{2,20}|model:.{1,120})$'),
  monthly_micros bigint      CHECK (monthly_micros >= 0),
  reason         text        NOT NULL CHECK (length(btrim(reason)) >= 10),
  operator       uuid        NOT NULL,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ai.reconciliation (
  id              bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider        text        NOT NULL,
  month           date        NOT NULL,
  invoice_micros  bigint      NOT NULL CHECK (invoice_micros >= 0),
  recorded_micros bigint      NOT NULL CHECK (recorded_micros >= 0),
  note            text        NOT NULL CHECK (length(btrim(note)) >= 10),
  operator        uuid        NOT NULL,
  at              timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER operator_write BEFORE INSERT OR UPDATE ON ai.spend_limit FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER record_change AFTER INSERT OR UPDATE ON ai.spend_limit FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_removed BEFORE DELETE ON ai.spend_limit FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
CREATE TRIGGER operator_write BEFORE INSERT ON ai.reconciliation FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER never_rewritten BEFORE UPDATE OR DELETE ON ai.reconciliation FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
GRANT SELECT ON ai.spend, ai.provider_hour, ai.reconciliation TO mr_platform;
GRANT SELECT ON ai.spend_limit TO mr_platform;
GRANT INSERT, UPDATE ON ai.spend_limit TO mr_platform;
GRANT INSERT ON ai.reconciliation TO mr_platform;

-- What one attempt was: the task row holds only the latest choice, and an agent task makes several calls.
ALTER TABLE app.ai_attempt ADD COLUMN route_version integer, ADD COLUMN prompt_version integer,
  ADD COLUMN call_kind text CHECK (call_kind ~ '^[a-z_]{1,40}$');
CREATE FUNCTION app.ai_attempt_evidence() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF (NEW.route_version, NEW.prompt_version, NEW.call_kind) IS DISTINCT FROM (OLD.route_version, OLD.prompt_version, OLD.call_kind) THEN
    RAISE EXCEPTION 'attempt: what was sent is not rewritten' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER evidence BEFORE UPDATE ON app.ai_attempt FOR EACH ROW EXECUTE FUNCTION app.ai_attempt_evidence();

-- What an operator later learns an attempt really cost, as a signed difference from what was recorded. The attempt itself
-- stays as it was. This moves the operator's totals only; a workspace's own budget still counts the attempt.
ALTER TABLE app.ai_attempt ADD CONSTRAINT ai_attempt_model_key UNIQUE (tenant_id, id, model);
CREATE TABLE ai.usage_correction (
  id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id    uuid        NOT NULL,
  attempt_id   uuid        NOT NULL,
  model        text        NOT NULL,
  month        date        NOT NULL CHECK (extract(day FROM month) = 1),
  delta_micros bigint      NOT NULL CHECK (delta_micros <> 0),
  reference    text        NOT NULL CHECK (length(btrim(reference)) BETWEEN 3 AND 200), -- the invoice line or usage report
  note         text        NOT NULL CHECK (length(btrim(note)) >= 10),
  operator     uuid        NOT NULL,
  at           timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, attempt_id, reference),
  FOREIGN KEY (tenant_id, attempt_id, model) REFERENCES app.ai_attempt (tenant_id, id, model)
);
CREATE TRIGGER operator_write BEFORE INSERT ON ai.usage_correction FOR EACH ROW EXECUTE FUNCTION ai.operator_write();
CREATE TRIGGER record_change AFTER INSERT ON ai.usage_correction FOR EACH ROW EXECUTE FUNCTION ai.record_change();
CREATE TRIGGER never_rewritten BEFORE UPDATE OR DELETE ON ai.usage_correction FOR EACH ROW EXECUTE FUNCTION ai.never_changed();
GRANT SELECT, INSERT ON ai.usage_correction TO mr_platform;

-- For the utilisation figure the worker reports.
GRANT USAGE ON SCHEMA ai TO mr_maintenance;
GRANT SELECT (scope, month, micros) ON ai.spend TO mr_maintenance;
GRANT SELECT (scope, monthly_micros) ON ai.spend_limit TO mr_maintenance;

-- The totals move as their own role, which can do nothing else: the application may cause them to move but cannot write or
-- read them.
CREATE ROLE mr_meter NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
GRANT USAGE ON SCHEMA ai TO mr_meter;
GRANT SELECT, INSERT, UPDATE ON ai.spend, ai.provider_hour TO mr_meter;
GRANT SELECT ON ai.spend_limit TO mr_meter;
CREATE SCHEMA ai_meter AUTHORIZATION mr_meter;
REVOKE ALL ON SCHEMA ai_meter FROM PUBLIC;
SET ROLE mr_meter;

-- The upsert locks the row until commit, so two requests cannot both take the last of a limit. Scopes are always taken in
-- the same order, which is what keeps this from deadlocking.
CREATE FUNCTION ai_meter.attempt_count() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  maker   text := split_part(NEW.model, ':', 1);
  scope_  text;
  total   bigint;
  ceiling bigint;
  change  bigint;
  month_  date := date_trunc('month', NEW.started_at)::date;
BEGIN
  IF TG_OP = 'INSERT' THEN
    change := NEW.reserved_micros;
  ELSIF OLD.outcome IS NULL AND NEW.outcome IS NOT NULL THEN
    change := coalesce(NEW.cost_micros, NEW.reserved_micros) - NEW.reserved_micros;
    INSERT INTO ai.provider_hour AS h (provider, hour, outcome, requests)
      VALUES (maker, date_trunc('hour', now()), NEW.outcome, 1)
      ON CONFLICT (provider, hour, outcome) DO UPDATE SET requests = h.requests + 1;
  ELSE
    RETURN NULL;
  END IF;
  FOREACH scope_ IN ARRAY ARRAY['platform', 'provider:' || maker, 'model:' || NEW.model] LOOP
    INSERT INTO ai.spend AS s (scope, month, micros) VALUES (scope_, month_, greatest(change, 0))
      ON CONFLICT (scope, month) DO UPDATE SET micros = greatest(s.micros + change, 0) RETURNING s.micros INTO total;
    IF TG_OP = 'INSERT' THEN
      SELECT l.monthly_micros INTO ceiling FROM ai.spend_limit l WHERE l.scope = scope_;
      IF ceiling IS NOT NULL AND total > ceiling THEN
        RAISE EXCEPTION 'spend_limit' USING ERRCODE = '55000';
      END IF;
    END IF;
  END LOOP;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION ai_meter.attempt_count() FROM PUBLIC;

-- A correction is not refused by a limit: the money is already spent.
CREATE FUNCTION ai_meter.correction_count() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  scope_ text;
BEGIN
  FOREACH scope_ IN ARRAY ARRAY['platform', 'provider:' || split_part(NEW.model, ':', 1), 'model:' || NEW.model] LOOP
    INSERT INTO ai.spend AS s (scope, month, micros) VALUES (scope_, NEW.month, greatest(NEW.delta_micros, 0))
      ON CONFLICT (scope, month) DO UPDATE SET micros = greatest(s.micros + NEW.delta_micros, 0);
  END LOOP;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION ai_meter.correction_count() FROM PUBLIC;

RESET ROLE;
CREATE TRIGGER spend AFTER INSERT OR UPDATE ON app.ai_attempt FOR EACH ROW EXECUTE FUNCTION ai_meter.attempt_count();
CREATE TRIGGER spend AFTER INSERT ON ai.usage_correction FOR EACH ROW EXECUTE FUNCTION ai_meter.correction_count();

-- A person may take back a task that has not started.
CREATE OR REPLACE FUNCTION app.ai_task_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND app.current_principal() IS NOT NULL THEN
    PERFORM app.require('ai.use');
    IF NOT (OLD.status = 'queued' AND NEW.status = 'denied' AND NEW.outcome = 'cancelled'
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

-- As 008, and a queued task may be taken back.
CREATE OR REPLACE FUNCTION app.ai_task_transition() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF NOT coalesce(OLD.status = 'queued' AND NEW.status = 'running'
          OR OLD.status = 'queued' AND NEW.status = 'denied' AND NEW.outcome = 'cancelled'
          OR OLD.status = 'running' AND NEW.status IN ('queued', 'succeeded', 'failed', 'denied'), false) THEN
    RAISE EXCEPTION 'task: % cannot become %', OLD.status, NEW.status USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;

COMMIT;
