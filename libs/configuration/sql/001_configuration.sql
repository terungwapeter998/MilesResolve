-- migration: 001_configuration
-- domain: configuration
-- purpose: Phase 23. Tenant-authored workflow, service-level and policy-parameter configurations: versioned drafts that
--   become immutable on submission, promotion through testing, staging and production, publication approved by Phase 16,
--   evidence in Phase 19 and events in Phase 8. It adds no second approval, policy or workflow engine.
-- compatibility: expand
-- recovery: forward-only: revoke config.publish from every role to stop all publication; published workflows, service
--   levels and policy drafts stay with the subsystems that own them
-- tenant-impact: medium
-- security-review: not yet reviewed
-- dynamic-sql-reviewed: policies for the tables of this file, names fixed in the statement
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires workflow 003, authorization 001, ledger 001 and events 001. Applied as a superuser. One transaction.

BEGIN;

-- ---- permissions and roles ------------------------------------------------------------------------------------------------
INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('config.read',    'See configurations, their versions and where they are published', false),
  ('config.author',  'Write, validate, simulate and submit configuration drafts', false),
  ('config.publish', 'Promote, publish, roll back and suspend configurations', true);
INSERT INTO identity.role (name) VALUES ('config_author'), ('config_publisher');
INSERT INTO identity.role_permission (role, permission) SELECT 'tenant_admin', code FROM identity.permission WHERE code LIKE 'config.%';
-- Publishing also needs the permission of whatever is published into (policy.manage, support.configure,
-- decision_policy.author). Neither role carries those, so configuration grants nothing over another subsystem.
INSERT INTO identity.role_permission (role, permission) VALUES
  ('config_author', 'config.read'), ('config_author', 'config.author'),
  ('config_publisher', 'config.read'), ('config_publisher', 'config.publish'), ('config_publisher', 'authorization.request'),
  ('authorization_approver', 'config.read'); -- whoever approves a publication can read what they are approving

-- ---- approval is Phase 16's -----------------------------------------------------------------------------------------------
-- One independent approver for a production publication, two for a critical one. Requesting, voting, expiry, revocation
-- and the single-use grant are all Phase 16's; nothing here records an approval of its own.
INSERT INTO ai.authz_operation VALUES
  ('configuration.publish', 'configuration', 'config.publish', 3, true, false, 'Publish a configuration version to production'),
  ('configuration.publish_critical', 'configuration', 'config.publish', 4, true, false,
    'Publish a configuration version that moves money or accounts without an approval step, or removes one');

SET ROLE mr_owner;

-- ---- definitions ----------------------------------------------------------------------------------------------------------
CREATE TABLE app.config_definition (
  tenant_id  uuid        NOT NULL REFERENCES platform.tenant (id),
  id         uuid        NOT NULL DEFAULT gen_random_uuid(),
  kind       text        NOT NULL CHECK (kind IN ('workflow', 'sla_targets', 'policy_parameters')),
  name       text        NOT NULL CHECK (name ~ '^[a-z][a-z0-9_-]{2,59}$'),
  title      text        NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 120),
  created_by uuid        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, kind, name)
);

CREATE TABLE app.config_version (
  tenant_id        uuid        NOT NULL,
  id               uuid        NOT NULL DEFAULT gen_random_uuid(),
  config_id        uuid        NOT NULL,
  version          integer     NOT NULL,
  state            text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'submitted', 'withdrawn')),
  schema_version   integer     NOT NULL CHECK (schema_version >= 1),
  content          jsonb       NOT NULL CHECK (jsonb_typeof(content) = 'object' AND octet_length(content::text) <= 65536),
  sha256           text        NOT NULL,
  revision         integer     NOT NULL DEFAULT 1,
  compiled         jsonb,
  compiler_version text        CHECK (length(compiler_version) <= 40),
  report           jsonb,
  risk             smallint    CHECK (risk BETWEEN 2 AND 4),
  template         text        CHECK (template ~ '^[a-z0-9_]{3,60}@[0-9]{1,3}$'), -- where the content started
  based_on         integer,
  note             text        NOT NULL CHECK (length(btrim(note)) BETWEEN 3 AND 500),
  created_by       uuid        NOT NULL,
  edited_by        uuid[]      NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  submitted_by     uuid,
  submitted_at     timestamptz,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, config_id, version),
  FOREIGN KEY (tenant_id, config_id) REFERENCES app.config_definition (tenant_id, id)
);
CREATE UNIQUE INDEX config_one_draft ON app.config_version (tenant_id, config_id) WHERE state = 'draft';

-- ---- where each version is in force. Append only: the newest row of an environment is what is active there ----------------
CREATE TABLE app.config_deployment (
  tenant_id   uuid        NOT NULL,
  seq         bigint      GENERATED ALWAYS AS IDENTITY,
  id          uuid        NOT NULL DEFAULT gen_random_uuid(),
  config_id   uuid        NOT NULL,
  version_id  uuid        NOT NULL,
  version     integer     NOT NULL,
  environment text        NOT NULL CHECK (environment IN ('testing', 'staging', 'production')),
  action      text        NOT NULL CHECK (action IN ('publish', 'rollback', 'suspend')),
  replaces    integer,    -- what the publisher saw active: a publication made on stale information is refused
  sha256      text        NOT NULL,
  risk        smallint    NOT NULL,
  grant_id    uuid,
  actor       uuid        NOT NULL,
  reason      text        NOT NULL CHECK (length(btrim(reason)) BETWEEN 20 AND 1000),
  at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, seq),
  UNIQUE (tenant_id, id),
  FOREIGN KEY (tenant_id, config_id) REFERENCES app.config_definition (tenant_id, id),
  FOREIGN KEY (tenant_id, version_id) REFERENCES app.config_version (tenant_id, id)
);
CREATE INDEX config_deployment_latest ON app.config_deployment (tenant_id, config_id, environment, seq DESC);

CREATE FUNCTION app.config_active(p_tenant uuid, p_config uuid, p_environment text) RETURNS integer LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
  SELECT CASE WHEN d.action = 'suspend' THEN NULL ELSE d.version END FROM app.config_deployment d
  WHERE d.tenant_id = p_tenant AND d.config_id = p_config AND d.environment = p_environment ORDER BY d.seq DESC LIMIT 1
$$;

-- The risk is computed here, from the compiled steps, so that no caller can understate it.
CREATE FUNCTION app.config_risk(p_tenant uuid, p_config uuid, p_compiled jsonb) RETURNS smallint LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  steps    jsonb := coalesce(p_compiled -> 'steps', '[]');
  live     jsonb;
  actions  integer;
  guarded  integer;
BEGIN
  SELECT count(*) INTO actions FROM jsonb_array_elements(steps) s WHERE s.value ->> 'kind' = 'action';
  SELECT count(*) INTO guarded FROM jsonb_array_elements(steps) s WHERE s.value ->> 'kind' = 'approval';
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(steps) s
             WHERE s.value ->> 'kind' = 'action' AND s.value ->> 'operation' IN ('refund.request', 'account.change_request'))
     AND guarded = 0 THEN
    RETURN 4;
  END IF;
  SELECT v.compiled -> 'steps' INTO live FROM app.config_version v
  WHERE v.tenant_id = p_tenant AND v.config_id = p_config AND v.version = app.config_active(p_tenant, p_config, 'production');
  IF live IS NOT NULL AND (SELECT count(*) FROM jsonb_array_elements(live) s WHERE s.value ->> 'kind' = 'approval') > guarded THEN
    RETURN 4;
  END IF;
  RETURN CASE WHEN actions > 0 THEN 3 ELSE 2 END;
END
$$;

-- ---- guards ----------------------------------------------------------------------------------------------------------------
CREATE FUNCTION app.config_definition_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'configuration: a definition is never changed or removed' USING ERRCODE = '55000';
  END IF;
  IF app.current_principal() IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a configuration is written by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('config.author');
  -- Taking a name that Phase 17 already runs under takes it away from direct definition, so it needs the right to define.
  IF NEW.kind = 'workflow' AND EXISTS (SELECT 1 FROM app.workflow_definition w WHERE w.tenant_id = NEW.tenant_id AND w.name = NEW.name) THEN
    PERFORM app.require('policy.manage');
  END IF;
  IF (SELECT count(*) FROM app.config_definition d WHERE d.tenant_id = NEW.tenant_id) >= 500 THEN
    RAISE EXCEPTION 'configuration: a workspace holds at most 500' USING ERRCODE = '55000';
  END IF;
  NEW.created_by := app.current_principal();
  NEW.created_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.config_definition
  FOR EACH ROW EXECUTE FUNCTION app.config_definition_guard();

CREATE FUNCTION app.config_version_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who uuid := app.current_principal();
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'configuration: a version is never removed' USING ERRCODE = '55000';
  END IF;
  IF who IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a configuration is written by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('config.author');
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('config:' || NEW.config_id::text, 0));
    NEW.version := 1 + coalesce((SELECT max(v.version) FROM app.config_version v
                                  WHERE v.tenant_id = NEW.tenant_id AND v.config_id = NEW.config_id), 0);
    IF NEW.version > 500 THEN
      RAISE EXCEPTION 'configuration: at most 500 versions' USING ERRCODE = '55000';
    END IF;
    NEW.state := 'draft';
    NEW.revision := 1;
    NEW.sha256 := encode(sha256(convert_to(NEW.content::text, 'UTF8')), 'hex');
    NEW.compiled := NULL;
    NEW.compiler_version := NULL;
    NEW.report := NULL;
    NEW.risk := NULL;
    NEW.created_by := who;
    NEW.edited_by := ARRAY[who];
    NEW.created_at := now();
    NEW.submitted_by := NULL;
    NEW.submitted_at := NULL;
    RETURN NEW;
  END IF;

  IF (NEW.tenant_id, NEW.id, NEW.config_id, NEW.version, NEW.template, NEW.based_on, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM (OLD.tenant_id, OLD.id, OLD.config_id, OLD.version, OLD.template, OLD.based_on, OLD.created_by, OLD.created_at)
     OR NEW.revision IS DISTINCT FROM OLD.revision + 1 THEN
    RAISE EXCEPTION 'configuration: the draft changed since you read it' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'draft' AND NEW.state = 'draft' THEN
    NEW.sha256 := encode(sha256(convert_to(NEW.content::text, 'UTF8')), 'hex');
    NEW.edited_by := CASE WHEN who = ANY (OLD.edited_by) THEN OLD.edited_by ELSE OLD.edited_by || who END;
    NEW.compiled := NULL;
    NEW.report := NULL;
    NEW.risk := NULL;
    RETURN NEW;
  END IF;
  -- Leaving draft, or withdrawing: nothing that was checked may change in the same step.
  IF (NEW.content, NEW.sha256, NEW.edited_by, NEW.note, NEW.schema_version)
     IS DISTINCT FROM (OLD.content, OLD.sha256, OLD.edited_by, OLD.note, OLD.schema_version) THEN
    RAISE EXCEPTION 'configuration: submitted content is never changed' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'draft' AND NEW.state = 'submitted' THEN
    IF NEW.compiled IS NULL OR NEW.compiler_version IS NULL OR NEW.report ->> 'sha256' IS DISTINCT FROM OLD.sha256
       OR NEW.report ->> 'errors' IS DISTINCT FROM '0' THEN
      RAISE EXCEPTION 'configuration: it has not passed validation of exactly this content' USING ERRCODE = '55000';
    END IF;
    NEW.risk := app.config_risk(NEW.tenant_id, NEW.config_id, NEW.compiled);
    NEW.submitted_by := who;
    NEW.submitted_at := now();
    RETURN NEW;
  END IF;
  IF OLD.state IN ('draft', 'submitted') AND NEW.state = 'withdrawn' THEN
    IF EXISTS (SELECT 1 FROM app.config_deployment d WHERE d.tenant_id = OLD.tenant_id AND d.version_id = OLD.id) THEN
      RAISE EXCEPTION 'configuration: a version that has been deployed is history, not withdrawn' USING ERRCODE = '55000';
    END IF;
    NEW.compiled := OLD.compiled;
    NEW.report := OLD.report;
    NEW.risk := OLD.risk;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'configuration: % cannot become %', OLD.state, NEW.state USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.config_version
  FOR EACH ROW EXECUTE FUNCTION app.config_version_guard();

CREATE FUNCTION app.config_deployment_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who    uuid := app.current_principal();
  v      app.config_version;
  active integer;
  before text;
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'deployment: a record is never rewritten or removed' USING ERRCODE = '55000';
  END IF;
  IF who IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a configuration is published by a person' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('config.publish');
  PERFORM pg_advisory_xact_lock(hashtextextended('config:' || NEW.config_id::text, 0));
  SELECT * INTO v FROM app.config_version x WHERE x.tenant_id = NEW.tenant_id AND x.id = NEW.version_id;
  IF NOT FOUND OR v.config_id <> NEW.config_id OR v.state <> 'submitted' THEN
    RAISE EXCEPTION 'deployment: only a submitted version of this configuration can be deployed' USING ERRCODE = '55000';
  END IF;
  NEW.version := v.version;
  NEW.sha256 := v.sha256;
  -- weighed again now: what a configuration touches can have become riskier since it was submitted
  NEW.risk := greatest(v.risk, app.config_risk(NEW.tenant_id, NEW.config_id, v.compiled));
  NEW.actor := who;
  NEW.at := now();
  active := app.config_active(NEW.tenant_id, NEW.config_id, NEW.environment);
  IF NEW.action = 'suspend' THEN
    IF NEW.environment <> 'production' OR active IS DISTINCT FROM v.version THEN
      RAISE EXCEPTION 'deployment: only what is active in production is suspended' USING ERRCODE = '55000';
    END IF;
    NEW.replaces := active;
    NEW.grant_id := NULL;
    RETURN NEW; -- stopping needs no second person; starting again does
  END IF;
  IF NEW.replaces IS DISTINCT FROM active THEN
    RAISE EXCEPTION 'deployment: what is active changed since you looked' USING ERRCODE = '55000';
  END IF;
  IF active = v.version THEN
    RAISE EXCEPTION 'deployment: that version is already active there' USING ERRCODE = '55000';
  END IF;
  IF NEW.action = 'rollback' THEN
    IF NOT EXISTS (SELECT 1 FROM app.config_deployment d WHERE d.tenant_id = NEW.tenant_id AND d.version_id = v.id
                   AND d.environment = NEW.environment AND d.action <> 'suspend') THEN
      RAISE EXCEPTION 'deployment: roll back to a version that was active there' USING ERRCODE = '55000';
    END IF;
  ELSE
    before := CASE NEW.environment WHEN 'staging' THEN 'testing' WHEN 'production' THEN 'staging' END;
    IF before IS NOT NULL AND NOT EXISTS (SELECT 1 FROM app.config_deployment d WHERE d.tenant_id = NEW.tenant_id
         AND d.version_id = v.id AND d.environment = before AND d.action <> 'suspend') THEN
      RAISE EXCEPTION 'deployment: publish to % first', before USING ERRCODE = '55000';
    END IF;
  END IF;

  IF NEW.environment <> 'production' THEN
    NEW.grant_id := NULL;
    RETURN NEW;
  END IF;
  -- The grant must be Phase 16's, for this version, used in this very transaction by the person publishing.
  IF NOT EXISTS (SELECT 1 FROM app.authz_grant g WHERE g.tenant_id = NEW.tenant_id AND g.id = NEW.grant_id
       AND g.principal_id = who AND g.resource_type = 'configuration' AND g.resource_id = v.id::text
       AND g.consumed_at = now()
       AND (g.operation = 'configuration.publish_critical' OR (NEW.risk < 4 AND g.operation = 'configuration.publish'))) THEN
    RAISE EXCEPTION 'authorization denied: production needs an approval of this version used now' USING ERRCODE = '42501';
  END IF;
  IF EXISTS (SELECT 1 FROM app.authz_grant g
       JOIN app.authz_request r ON r.tenant_id = g.tenant_id AND r.decision_id = g.decision_id
       JOIN app.authz_vote x ON x.tenant_id = r.tenant_id AND x.request_id = r.id AND x.decision = 'approved'
       WHERE g.tenant_id = NEW.tenant_id AND g.id = NEW.grant_id
         AND (x.decided_by = ANY (v.edited_by) OR x.decided_by = v.submitted_by)) THEN
    RAISE EXCEPTION 'authorization denied: whoever wrote a version does not approve it' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.config_deployment
  FOR EACH ROW EXECUTE FUNCTION app.config_deployment_guard();

-- The event is written with the deployment, so neither can happen without the other. It carries no content.
CREATE FUNCTION app.config_deployed() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO app.event (tenant_id, type, version, aggregate_type, aggregate_id, correlation_id, occurred_at, data)
  VALUES (NEW.tenant_id,
    CASE WHEN NEW.action = 'suspend' THEN 'configuration.suspended' WHEN NEW.action = 'rollback' THEN 'configuration.rolled_back'
         WHEN NEW.environment = 'production' THEN 'configuration.published' ELSE 'configuration.promoted' END,
    1, 'configuration', NEW.config_id, NEW.id, now(),
    jsonb_build_object('configurationId', NEW.config_id, 'version', NEW.version, 'environment', NEW.environment, 'sha256', NEW.sha256));
  RETURN NULL;
END
$$;
CREATE TRIGGER announce AFTER INSERT ON app.config_deployment FOR EACH ROW EXECUTE FUNCTION app.config_deployed();

-- ---- isolation -------------------------------------------------------------------------------------------------------------
CREATE FUNCTION app.config_may_read() RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT app.current_principal() IS NOT NULL AND app.authz_holds(app.current_principal(), 'config.read')
$$;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['config_definition', 'config_version', 'config_deployment'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app
      USING (tenant_id = app.current_tenant() AND (SELECT app.config_may_read())) WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
END
$$;

-- Figures for the worker: counts across workspaces, never names or content.
CREATE POLICY counts ON app.config_deployment FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY counts ON app.config_version FOR SELECT TO mr_maintenance USING (true);

INSERT INTO events.event_type (type, version, owner, category, classification, publisher_role) VALUES
  ('configuration.promoted', 1, 'configuration', 'domain', 'internal', 'mr_app'),
  ('configuration.published', 1, 'configuration', 'domain', 'internal', 'mr_app'),
  ('configuration.rolled_back', 1, 'configuration', 'domain', 'internal', 'mr_app'),
  ('configuration.suspended', 1, 'configuration', 'domain', 'internal', 'mr_app');

RESET ROLE;

REVOKE ALL ON app.config_definition, app.config_version, app.config_deployment FROM PUBLIC;
GRANT SELECT, INSERT (tenant_id, kind, name, title, created_by) ON app.config_definition TO mr_app;
GRANT SELECT, INSERT (tenant_id, config_id, version, schema_version, content, sha256, template, based_on, note, created_by, edited_by),
  UPDATE (state, content, note, revision, compiled, compiler_version, report) ON app.config_version TO mr_app;
GRANT SELECT, INSERT (tenant_id, config_id, version_id, version, environment, action, replaces, sha256, risk, grant_id, actor, reason)
  ON app.config_deployment TO mr_app;
GRANT SELECT (tenant_id, state, created_at) ON app.config_version TO mr_maintenance;
GRANT SELECT (tenant_id, environment, action, at) ON app.config_deployment TO mr_maintenance;

-- ---- Phase 16 knows a configuration version as a thing that can be approved -------------------------------------------------
CREATE OR REPLACE FUNCTION app.authz_resource_exists(p_tenant uuid, p_type text, p_id text) RETURNS boolean LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
BEGIN
  IF p_type = 'configuration' THEN
    RETURN p_id = p_tenant::text
      OR EXISTS (SELECT 1 FROM app.config_version v WHERE v.tenant_id = p_tenant AND v.id::text = p_id AND v.state = 'submitted');
  ELSIF p_type = 'policy' THEN
    RETURN EXISTS (SELECT 1 FROM app.decision_policy_version v WHERE v.tenant_id = p_tenant AND v.policy_key = p_id);
  ELSIF p_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RETURN false;
  ELSIF p_type = 'action' THEN
    RETURN EXISTS (SELECT 1 FROM app.operation o WHERE o.tenant_id = p_tenant AND o.id = p_id::uuid);
  ELSIF p_type = 'customer' THEN
    RETURN EXISTS (SELECT 1 FROM app.customer_entity c WHERE c.tenant_id = p_tenant AND c.id = p_id::uuid);
  ELSIF p_type = 'membership' THEN
    RETURN EXISTS (SELECT 1 FROM app.membership m WHERE m.tenant_id = p_tenant AND m.id = p_id::uuid);
  END IF;
  RETURN false;
END
$$;

-- ---- a workflow name under configuration governance is defined only by publishing it ---------------------------------------
-- Reads with the owner's rights: someone who may release a workflow but not read configuration must not, for that reason,
-- be told the name is free. The tenant is still named in every predicate.
CREATE FUNCTION app.config_workflow_managed() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
BEGIN
  -- SECURITY NOTE: the test reads what exists, not a setting the caller could make.
  IF EXISTS (SELECT 1 FROM app.config_definition c WHERE c.tenant_id = NEW.tenant_id AND c.kind = 'workflow' AND c.name = NEW.name)
     AND NOT EXISTS (
       SELECT 1 FROM app.config_definition c
       JOIN app.config_deployment d ON d.tenant_id = c.tenant_id AND d.config_id = c.id
       JOIN app.config_version v ON v.tenant_id = d.tenant_id AND v.id = d.version_id
       WHERE c.tenant_id = NEW.tenant_id AND c.kind = 'workflow' AND c.name = NEW.name AND d.environment = 'production'
         AND d.action <> 'suspend' AND d.at = now() AND d.actor = app.current_principal() AND v.compiled -> 'steps' = NEW.steps) THEN
    RAISE EXCEPTION 'workflow: this name is published from the configuration platform' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION app.config_workflow_managed() FROM PUBLIC;
CREATE TRIGGER zz_managed BEFORE INSERT ON app.workflow_definition FOR EACH ROW EXECUTE FUNCTION app.config_workflow_managed();

-- ---- evidence (Phase 19) ---------------------------------------------------------------------------------------------------
INSERT INTO ledger.producer (code, class, authority, ref_columns, execution_column, workflow_column, time_column, fields, hashed) VALUES
  ('configuration.deployment', 'governance', 'system_record', '{id}', NULL, NULL, 'at',
    '{config_id,version_id,version,environment,action,sha256,risk,grant_id,actor}', '{reason}');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.config_deployment FOR EACH ROW EXECUTE FUNCTION ledger.capture('configuration.deployment');
UPDATE ledger.producer SET source = 'app.config_deployment'::regclass WHERE code = 'configuration.deployment';

COMMIT;
