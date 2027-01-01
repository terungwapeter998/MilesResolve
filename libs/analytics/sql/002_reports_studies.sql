-- migration: 002_reports_studies
-- domain: analytics
-- purpose: Phase 25. Saved and scheduled reports, experiments, forecasts kept for checking, assumptions behind savings
--   estimates, and aggregate figures across workspaces for a platform operator.
-- compatibility: expand
-- recovery: forward-only: set reports inactive and stop experiments; tables can be dropped
-- tenant-impact: medium
-- security-review: not yet reviewed
-- dynamic-sql-reviewed: policies for the tables of this file, names fixed in the statement
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires analytics 001 and events 001. Applied as a superuser. One transaction.

BEGIN;

SET ROLE mr_owner;

ALTER TABLE app.analytics_fact ADD COLUMN quantity numeric, ADD COLUMN quantity_of numeric;

-- The next time a schedule falls due, counted in its own time zone, so a clock change does not move or repeat it.
CREATE FUNCTION app.next_report_run(p_cadence text, p_hour integer, p_zone text, p_after timestamptz) RETURNS timestamptz
LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  WITH a AS (SELECT p_after AT TIME ZONE p_zone AS local,
                    CASE p_cadence WHEN 'daily' THEN 'day' WHEN 'weekly' THEN 'week' ELSE 'month' END AS unit),
       c AS (SELECT local, unit, date_trunc(unit, local) + make_interval(hours => p_hour) AS first FROM a)
  SELECT CASE WHEN p_cadence = 'manual' THEN NULL ELSE
    (CASE WHEN first > local THEN first ELSE date_trunc(unit, local + ('1 ' || unit)::interval) + make_interval(hours => p_hour) END)
      AT TIME ZONE p_zone END
  FROM c
$$;

CREATE TABLE app.analytics_report (
  tenant_id   uuid        NOT NULL REFERENCES platform.tenant (id),
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  owner       uuid        NOT NULL,
  name        text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  items       jsonb       NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) BETWEEN 1 AND 20),
  days        integer     NOT NULL CHECK (days BETWEEN 1 AND 400),
  timezone    text        NOT NULL CHECK (length(timezone) BETWEEN 1 AND 60),
  cadence     text        NOT NULL CHECK (cadence IN ('manual', 'daily', 'weekly', 'monthly')),
  hour        integer     NOT NULL DEFAULT 7 CHECK (hour BETWEEN 0 AND 23),
  next_run_at timestamptz,
  active      boolean     NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX analytics_report_due ON app.analytics_report (next_run_at) WHERE active AND next_run_at IS NOT NULL;

-- A report as it came out, once per due time. Nothing is sent anywhere: it is read here, under the reader's own permissions.
CREATE TABLE app.analytics_report_run (
  tenant_id     uuid        NOT NULL,
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  report_id     uuid        NOT NULL,
  scheduled_for timestamptz NOT NULL,
  status        text        NOT NULL CHECK (status IN ('ok', 'skipped', 'failed')),
  reason        text        CHECK (length(reason) <= 60),
  content       jsonb       CHECK (octet_length(content::text) <= 2000000),
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, report_id, scheduled_for),
  FOREIGN KEY (tenant_id, report_id) REFERENCES app.analytics_report (tenant_id, id)
);

CREATE TABLE app.analytics_experiment (
  tenant_id       uuid        NOT NULL REFERENCES platform.tenant (id),
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  name            text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  hypothesis      text        NOT NULL CHECK (length(btrim(hypothesis)) BETWEEN 20 AND 1000),
  primary_metric  text        NOT NULL,
  guardrails      text[]      NOT NULL DEFAULT '{}' CHECK (cardinality(guardrails) <= 5),
  category        text,       -- eligibility: NULL means any
  channel         text,
  control_text    text        NOT NULL CHECK (length(btrim(control_text)) BETWEEN 10 AND 1000),
  treatment_text  text        NOT NULL CHECK (length(btrim(treatment_text)) BETWEEN 10 AND 1000),
  baseline_percent numeric    NOT NULL CHECK (baseline_percent > 0 AND baseline_percent < 100),
  min_effect_points numeric   NOT NULL CHECK (min_effect_points > 0 AND min_effect_points <= 50),
  sample_per_arm  integer     NOT NULL CHECK (sample_per_arm > 0),
  state           text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'approved', 'running', 'stopped')),
  created_by      uuid        NOT NULL,
  approved_by     uuid,
  started_at      timestamptz,
  stopped_at      timestamptz,
  stop_reason     text        CHECK (length(btrim(stop_reason)) BETWEEN 10 AND 500),
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
-- one at a time, so that no case is in two experiments
CREATE UNIQUE INDEX analytics_experiment_one_running ON app.analytics_experiment (tenant_id) WHERE state = 'running';

CREATE TABLE app.analytics_assignment (
  tenant_id     uuid        NOT NULL,
  experiment_id uuid        NOT NULL,
  case_id       uuid        NOT NULL,
  arm           text        NOT NULL CHECK (arm IN ('control', 'treatment')),
  at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, experiment_id, case_id),
  FOREIGN KEY (tenant_id, experiment_id) REFERENCES app.analytics_experiment (tenant_id, id)
);

CREATE TABLE app.analytics_forecast (
  tenant_id     uuid        NOT NULL REFERENCES platform.tenant (id),
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  metric        text        NOT NULL,
  method        text        NOT NULL CHECK (length(method) <= 40),
  history_days  integer     NOT NULL,
  backtest_error numeric,
  points        jsonb       NOT NULL CHECK (jsonb_typeof(points) = 'array'),
  made_by       uuid        NOT NULL,
  made_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE app.analytics_baseline (
  tenant_id         uuid        NOT NULL REFERENCES platform.tenant (id),
  id                uuid        NOT NULL DEFAULT gen_random_uuid(),
  operation         text        NOT NULL CHECK (length(operation) BETWEEN 1 AND 80),
  minutes_low       integer     NOT NULL CHECK (minutes_low BETWEEN 0 AND 10000),
  minutes_high      integer     NOT NULL CHECK (minutes_high BETWEEN 0 AND 10000 AND minutes_high >= minutes_low),
  hourly_cost_minor bigint      NOT NULL CHECK (hourly_cost_minor BETWEEN 0 AND 100000000),
  currency          text        NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  evidence          text        NOT NULL CHECK (length(btrim(evidence)) BETWEEN 20 AND 500),
  entered_by        uuid        NOT NULL,
  entered_at        timestamptz NOT NULL DEFAULT now(),
  replaced_at       timestamptz,
  PRIMARY KEY (tenant_id, id)
);
CREATE UNIQUE INDEX analytics_baseline_current ON app.analytics_baseline (tenant_id, operation) WHERE replaced_at IS NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['analytics_report', 'analytics_report_run', 'analytics_experiment', 'analytics_assignment',
                           'analytics_forecast', 'analytics_baseline'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['analytics_experiment', 'analytics_forecast', 'analytics_baseline'] LOOP
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app
      USING (tenant_id = app.current_tenant() AND (app.current_principal() IS NULL OR app.authz_holds(app.current_principal(), ''analytics.read'')))
      WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
END
$$;
-- those who work cases must see which arm a case is in
CREATE POLICY tenant_isolation ON app.analytics_assignment TO mr_app
  USING (tenant_id = app.current_tenant() AND (app.current_principal() IS NULL OR app.authz_holds(app.current_principal(), 'analytics.read')
         OR app.authz_holds(app.current_principal(), 'support.work')))
  WITH CHECK (tenant_id = app.current_tenant() AND app.current_principal() IS NULL);
-- a report is its owner's, and an analytics manager's
CREATE POLICY tenant_isolation ON app.analytics_report TO mr_app
  USING (tenant_id = app.current_tenant() AND (app.current_principal() IS NULL OR app.authz_holds(app.current_principal(), 'analytics.manage')
         OR (owner = app.current_principal() AND app.authz_holds(app.current_principal(), 'analytics.export'))))
  WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY tenant_isolation ON app.analytics_report_run TO mr_app
  USING (tenant_id = app.current_tenant() AND EXISTS (SELECT 1 FROM app.analytics_report r
         WHERE r.tenant_id = app.current_tenant() AND r.id = report_id))
  WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY runner ON app.analytics_report FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY removal ON app.analytics_report_run TO mr_maintenance USING (true) WITH CHECK (false);
CREATE POLICY runner ON app.analytics_experiment FOR SELECT TO mr_maintenance USING (true);

CREATE FUNCTION app.analytics_report_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'report: switch it off instead' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NULL THEN -- the scheduler moves the due time and nothing else
    IF TG_OP <> 'UPDATE' OR to_jsonb(NEW) - 'next_run_at' IS DISTINCT FROM to_jsonb(OLD) - 'next_run_at' THEN
      RAISE EXCEPTION 'authorization denied: a report is defined by a person' USING ERRCODE = '42501';
    END IF;
    RETURN NEW;
  END IF;
  PERFORM app.require('analytics.export');
  IF TG_OP = 'INSERT' THEN
    NEW.owner := app.current_principal();
    NEW.created_at := now();
    NEW.next_run_at := app.next_report_run(NEW.cadence, NEW.hour, NEW.timezone, now());
  ELSIF to_jsonb(NEW) - 'active' - 'next_run_at' IS DISTINCT FROM to_jsonb(OLD) - 'active' - 'next_run_at' THEN
    RAISE EXCEPTION 'report: only switched on or off; save a new one to change it' USING ERRCODE = '55000';
  ELSE
    NEW.next_run_at := CASE WHEN NEW.active THEN app.next_report_run(NEW.cadence, NEW.hour, NEW.timezone, now()) END;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.analytics_report FOR EACH ROW EXECUTE FUNCTION app.analytics_report_guard();

-- a scheduled result is the system's record of what was computed: no person writes or alters one
CREATE FUNCTION app.analytics_report_run_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_user = 'mr_maintenance' AND TG_OP = 'DELETE' THEN
    RETURN OLD; -- retention
  END IF;
  IF TG_OP <> 'INSERT' OR app.current_principal() IS NOT NULL THEN
    RAISE EXCEPTION 'authorization denied: scheduled results are written once, by the system' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.analytics_report_run
  FOR EACH ROW EXECUTE FUNCTION app.analytics_report_run_guard();

CREATE FUNCTION app.analytics_experiment_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' OR app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: an experiment is run by people and kept' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('analytics.manage');
  IF TG_OP = 'INSERT' THEN
    NEW.state := 'draft';
    NEW.created_by := app.current_principal();
    NEW.approved_by := NULL;
    NEW.started_at := NULL;
    NEW.stopped_at := NULL;
    RETURN NEW;
  END IF;
  -- what was registered is what is analysed: no choosing the measure afterwards
  IF to_jsonb(NEW) - ARRAY['state', 'approved_by', 'started_at', 'stopped_at', 'stop_reason']
     IS DISTINCT FROM to_jsonb(OLD) - ARRAY['state', 'approved_by', 'started_at', 'stopped_at', 'stop_reason'] THEN
    RAISE EXCEPTION 'experiment: the definition is fixed; register a new one' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'draft' AND NEW.state = 'approved' THEN
    IF app.current_principal() = OLD.created_by THEN
      RAISE EXCEPTION 'authorization denied: another person approves an experiment' USING ERRCODE = '42501';
    END IF;
    NEW.approved_by := app.current_principal();
  ELSIF OLD.state = 'approved' AND NEW.state = 'running' THEN
    NEW.started_at := now();
    NEW.approved_by := OLD.approved_by;
  ELSIF OLD.state IN ('draft', 'approved', 'running') AND NEW.state = 'stopped' THEN
    IF NEW.stop_reason IS NULL THEN
      RAISE EXCEPTION 'experiment: say why it stops' USING ERRCODE = '22023';
    END IF;
    NEW.stopped_at := now();
    NEW.started_at := OLD.started_at;
    NEW.approved_by := OLD.approved_by;
  ELSE
    RAISE EXCEPTION 'experiment: not a step it can take' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.analytics_experiment FOR EACH ROW EXECUTE FUNCTION app.analytics_experiment_guard();

CREATE FUNCTION app.analytics_assignment_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP <> 'INSERT' OR app.current_principal() IS NOT NULL THEN
    RAISE EXCEPTION 'authorization denied: arms are assigned by the system and never moved' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.analytics_assignment FOR EACH ROW EXECUTE FUNCTION app.analytics_assignment_guard();

CREATE FUNCTION app.analytics_entry_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' OR app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: entered by a person and kept' USING ERRCODE = '42501';
  END IF;
  IF TG_TABLE_NAME = 'analytics_baseline' THEN
    PERFORM app.require('analytics.manage');
    IF TG_OP = 'UPDATE' THEN
      NEW := OLD;
      NEW.replaced_at := now();
    ELSE
      NEW.entered_by := app.current_principal();
      NEW.entered_at := now();
    END IF;
  ELSE
    PERFORM app.require('analytics.read');
    IF TG_OP = 'UPDATE' THEN
      RAISE EXCEPTION 'forecast: never rewritten' USING ERRCODE = '55000';
    END IF;
    NEW.made_by := app.current_principal();
    NEW.made_at := now();
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.analytics_baseline FOR EACH ROW EXECUTE FUNCTION app.analytics_entry_guard();
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.analytics_forecast FOR EACH ROW EXECUTE FUNCTION app.analytics_entry_guard();

GRANT EXECUTE ON FUNCTION app.next_report_run(text, integer, text, timestamptz) TO mr_app;
GRANT SELECT, INSERT, UPDATE ON app.analytics_report, app.analytics_experiment, app.analytics_baseline TO mr_app;
GRANT SELECT, INSERT ON app.analytics_report_run, app.analytics_assignment, app.analytics_forecast TO mr_app;
GRANT SELECT (tenant_id, active, next_run_at) ON app.analytics_report TO mr_maintenance;
GRANT SELECT (tenant_id, created_at), DELETE ON app.analytics_report_run TO mr_maintenance;
GRANT SELECT (tenant_id, state) ON app.analytics_experiment TO mr_maintenance;

RESET ROLE;

-- ---- across workspaces ---------------------------------------------------------------------------------------------------
-- For a platform operator with a live second factor. These run with the owner of the database's rights because row security
-- otherwise hides every workspace; each checks the operator first, returns only totals, and is recorded.
CREATE TABLE platform.analytics_read (
  operator uuid NOT NULL, what text NOT NULL, at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- A figure appears only when at least five workspaces contributed, so that none can be picked out of it.
CREATE FUNCTION platform.analytics_measures(p_operator uuid, p_days integer)
RETURNS TABLE (week timestamptz, kind text, state text, workspaces integer, records bigint)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM events.authenticate_operator(p_operator);
  INSERT INTO platform.analytics_read (operator, what) VALUES (p_operator, 'measures');
  RETURN QUERY SELECT date_trunc('week', f.occurred_at, 'UTC'), f.kind, f.state, count(DISTINCT f.tenant_id)::int, count(*)
    FROM app.analytics_fact f
    WHERE f.occurred_at > now() - make_interval(days => least(greatest(p_days, 7), 400)) AND f.kind <> 'workload'
    GROUP BY 1, 2, 3 HAVING count(DISTINCT f.tenant_id) >= 5 ORDER BY 1, 2, 3;
END
$$;

-- What each workspace consumes, for capacity and billing: volumes and calculated model cost, no outcomes and no content.
CREATE FUNCTION platform.analytics_usage(p_operator uuid, p_days integer)
RETURNS TABLE (tenant_id uuid, messages bigint, actions bigint, model_calls bigint, model_cost_micros numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM events.authenticate_operator(p_operator);
  INSERT INTO platform.analytics_read (operator, what) VALUES (p_operator, 'usage');
  RETURN QUERY SELECT f.tenant_id, count(*) FILTER (WHERE f.kind = 'message'), count(*) FILTER (WHERE f.kind = 'action'),
      count(*) FILTER (WHERE f.kind = 'ai_attempt'), sum(f.amount_micros) FILTER (WHERE f.kind = 'ai_attempt')
    FROM app.analytics_fact f WHERE f.occurred_at > now() - make_interval(days => least(greatest(p_days, 1), 400))
    GROUP BY f.tenant_id ORDER BY 4 DESC LIMIT 500;
END
$$;

CREATE FUNCTION platform.analytics_health(p_operator uuid)
RETURNS TABLE (tenant_id uuid, kind text, status text, projected_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM events.authenticate_operator(p_operator);
  INSERT INTO platform.analytics_read (operator, what) VALUES (p_operator, 'health');
  RETURN QUERY SELECT s.tenant_id, s.kind, s.status, s.projected_at FROM app.analytics_source_state s
    WHERE s.status <> 'ok' OR s.projected_at < now() - interval '1 hour' ORDER BY s.projected_at NULLS FIRST LIMIT 500;
END
$$;

REVOKE ALL ON FUNCTION platform.analytics_measures(uuid, integer), platform.analytics_usage(uuid, integer),
  platform.analytics_health(uuid) FROM PUBLIC;
GRANT USAGE ON SCHEMA platform TO mr_platform;
GRANT EXECUTE ON FUNCTION platform.analytics_measures(uuid, integer), platform.analytics_usage(uuid, integer),
  platform.analytics_health(uuid) TO mr_platform;

COMMIT;
