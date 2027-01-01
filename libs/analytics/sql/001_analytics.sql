-- migration: 001_analytics
-- domain: analytics
-- purpose: Phase 25. Content-free analytical facts rebuilt from the records of other domains, their freshness and quality,
--   hand-entered costs, and a log of exports. Analytics owns no business fact: everything here can be rebuilt or is its own.
-- compatibility: expand
-- recovery: forward-only: turn app.analytics_setting off to stop projection; facts can be deleted and rebuilt
-- tenant-impact: medium
-- security-review: not yet reviewed
-- dynamic-sql-reviewed: policies for the tables of this file, names fixed in the statement
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires authorization 001. Applied as a superuser. One transaction.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('analytics.read',   'See operational measures and cost records of the workspace', false),
  ('analytics.export', 'Take measures out of the platform as a file', false),
  ('analytics.manage', 'Turn measurement on or off and record costs', true);
INSERT INTO identity.role_permission (role, permission) SELECT 'tenant_admin', code FROM identity.permission WHERE code LIKE 'analytics.%';
INSERT INTO identity.role_permission (role, permission) VALUES
  ('support_manager', 'analytics.read'), ('support_manager', 'analytics.export');

SET ROLE mr_owner;

CREATE TABLE app.analytics_setting (
  tenant_id  uuid        PRIMARY KEY REFERENCES platform.tenant (id),
  enabled    boolean     NOT NULL DEFAULT false,
  changed_by uuid        NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

-- One row per source record. Identifiers, states, codes and durations only: never words, names or customer identifiers.
CREATE TABLE app.analytics_fact (
  tenant_id         uuid        NOT NULL REFERENCES platform.tenant (id),
  kind              text        NOT NULL CHECK (kind ~ '^[a-z_]{1,30}$'),
  source_id         text        NOT NULL CHECK (length(source_id) <= 80), -- the lineage back to the record
  occurred_at       timestamptz NOT NULL, -- when it happened in the business, not when it was read here
  finished_at       timestamptz,
  dims              jsonb       NOT NULL DEFAULT '{}',
  state             text        NOT NULL,
  outcome           text,
  duration_seconds  numeric,
  response_seconds  numeric,
  flags             text[]      NOT NULL DEFAULT '{}',
  amount_micros     bigint,     -- millionths of a US dollar, as the AI runtime calculated it
  tokens            bigint,
  transform_version integer     NOT NULL,
  projected_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, kind, source_id)
);
CREATE INDEX analytics_fact_window ON app.analytics_fact (tenant_id, kind, occurred_at);

CREATE TABLE app.analytics_source_state (
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  kind         text        NOT NULL,
  projected_at timestamptz,          -- the last successful pass
  attempted_at timestamptz NOT NULL,
  status       text        NOT NULL CHECK (status IN ('ok', 'failed', 'discrepancy')),
  source_rows  integer,
  fact_rows    integer,
  error        text        CHECK (length(error) <= 20),
  quality      jsonb       NOT NULL DEFAULT '{}',
  PRIMARY KEY (tenant_id, kind)
);

-- Costs the platform cannot observe, entered by a person with their evidence. Money is whole minor units, never converted.
CREATE TABLE app.analytics_cost (
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  category     text        NOT NULL CHECK (category IN ('ai', 'messaging', 'connector', 'infrastructure', 'labour', 'other')),
  provider     text        NOT NULL CHECK (length(btrim(provider)) BETWEEN 1 AND 80),
  currency     text        NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount_minor bigint      NOT NULL CHECK (amount_minor >= 0),
  period_start date        NOT NULL,
  period_end   date        NOT NULL CHECK (period_end >= period_start),
  method       text        NOT NULL CHECK (method IN ('observed', 'provider_reported', 'allocated', 'estimated')),
  evidence     text        NOT NULL CHECK (length(btrim(evidence)) BETWEEN 10 AND 500),
  entered_by   uuid        NOT NULL,
  entered_at   timestamptz NOT NULL DEFAULT now(),
  voided_by    uuid,
  voided_at    timestamptz,
  PRIMARY KEY (tenant_id, id)
);

CREATE TABLE app.analytics_export (
  tenant_id uuid        NOT NULL REFERENCES platform.tenant (id),
  id        uuid        NOT NULL DEFAULT gen_random_uuid(),
  metric    text        NOT NULL,
  version   integer     NOT NULL,
  request   jsonb       NOT NULL,
  rows      integer     NOT NULL,
  by        uuid        NOT NULL DEFAULT app.current_principal(),
  at        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['analytics_setting', 'analytics_fact', 'analytics_source_state', 'analytics_cost', 'analytics_export'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    -- the worker (no person), or a person who may read measures; membership of the workspace is not enough
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app
      USING (tenant_id = app.current_tenant() AND (app.current_principal() IS NULL OR app.authz_holds(app.current_principal(), ''analytics.read'')))
      WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
END
$$;
CREATE POLICY runner ON app.analytics_setting FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY runner ON app.analytics_source_state FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY removal ON app.analytics_fact TO mr_maintenance USING (true) WITH CHECK (false);

CREATE FUNCTION app.analytics_setting_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' OR app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a person turns measurement on or off' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('analytics.manage');
  NEW.changed_by := app.current_principal();
  NEW.changed_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.analytics_setting FOR EACH ROW EXECUTE FUNCTION app.analytics_setting_guard();

-- facts and their state are the worker's: nobody types a number into a dashboard
CREATE FUNCTION app.analytics_system_only() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF current_user = 'mr_maintenance' THEN -- retention; it can only delete, and may not call the principal function
    RETURN coalesce(NEW, OLD);
  END IF;
  IF app.current_principal() IS NOT NULL THEN
    RAISE EXCEPTION 'authorization denied: measures are produced by the system' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce(NEW, OLD);
END
$$;
CREATE TRIGGER system_only BEFORE INSERT OR UPDATE OR DELETE ON app.analytics_fact FOR EACH ROW EXECUTE FUNCTION app.analytics_system_only();
CREATE TRIGGER system_only BEFORE INSERT OR UPDATE OR DELETE ON app.analytics_source_state FOR EACH ROW EXECUTE FUNCTION app.analytics_system_only();

CREATE FUNCTION app.analytics_cost_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' OR app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a cost is recorded by a person and kept' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('analytics.manage');
  IF TG_OP = 'INSERT' THEN
    NEW.entered_by := app.current_principal();
    NEW.entered_at := now();
    NEW.voided_by := NULL;
    NEW.voided_at := NULL;
    RETURN NEW;
  END IF;
  IF OLD.voided_at IS NOT NULL THEN
    RAISE EXCEPTION 'cost: already voided' USING ERRCODE = '55000';
  END IF;
  NEW.voided_by := app.current_principal();
  NEW.voided_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.analytics_cost FOR EACH ROW EXECUTE FUNCTION app.analytics_cost_guard();

CREATE FUNCTION app.analytics_export_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP <> 'INSERT' OR app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'export: the log is only added to' USING ERRCODE = '55000';
  END IF;
  PERFORM app.require('analytics.export');
  NEW.by := app.current_principal();
  NEW.at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.analytics_export FOR EACH ROW EXECUTE FUNCTION app.analytics_export_guard();

GRANT SELECT, INSERT, UPDATE ON app.analytics_setting, app.analytics_source_state TO mr_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON app.analytics_fact TO mr_app;
GRANT SELECT, INSERT (tenant_id, category, provider, currency, amount_minor, period_start, period_end, method, evidence, entered_by),
  UPDATE (voided_at) ON app.analytics_cost TO mr_app;
GRANT SELECT, INSERT (tenant_id, metric, version, request, rows) ON app.analytics_export TO mr_app;
GRANT SELECT (tenant_id, enabled) ON app.analytics_setting TO mr_maintenance;
GRANT SELECT (tenant_id, kind, attempted_at, status) ON app.analytics_source_state TO mr_maintenance;
GRANT SELECT (tenant_id, occurred_at), DELETE ON app.analytics_fact TO mr_maintenance;

RESET ROLE;
COMMIT;
