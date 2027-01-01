-- migration: 001_integration
-- domain: integration
-- purpose: Phase 22. Which connector versions may be installed, a workspace's installations and their lifecycle, read
--   synchronisation with checkpoints, external records with provenance, governed mappings and webhook receipts.
-- compatibility: expand
-- recovery: forward-only: set every row of integration.connector to 'withdrawn' to stop every call and every webhook
-- tenant-impact: high
-- security-review: not yet reviewed. mr_ingress reads installations of every workspace to route a webhook.
-- dynamic-sql-reviewed: policies for the tables of this file, names fixed in the statement
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires events 001, interaction 001, authorization 001 and ledger 001. Applied as a superuser. One transaction.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('integration.read',   'See connectors, their health and what they have brought in', false),
  ('integration.manage', 'Install, configure, synchronise and remove connectors', true);
INSERT INTO identity.role_permission (role, permission) SELECT 'tenant_admin', code FROM identity.permission WHERE code LIKE 'integration.%';

CREATE SCHEMA integration;
REVOKE ALL ON SCHEMA integration FROM PUBLIC;
GRANT USAGE ON SCHEMA integration TO mr_app, mr_ingress, mr_maintenance, mr_platform;
GRANT USAGE, CREATE ON SCHEMA integration TO mr_owner;

SET ROLE mr_owner;

-- ---- the registry: the platform's, not a workspace's -----------------------------------------------------------------------
CREATE TABLE integration.connector (
  connector   text    NOT NULL CHECK (connector ~ '^[a-z][a-z0-9_]{2,39}$'),
  version     integer NOT NULL CHECK (version >= 1),
  state       text    NOT NULL CHECK (state IN ('approved', 'unapproved', 'withdrawn')),
  verified_against text NOT NULL DEFAULT 'nothing' CHECK (verified_against IN ('nothing', 'contract', 'sandbox', 'production')),
  PRIMARY KEY (connector, version)
);
INSERT INTO integration.connector (connector, version, state) VALUES
  ('stripe', 1, 'approved'), ('shopify', 1, 'approved'), ('zendesk', 1, 'approved'), ('paystack', 1, 'unapproved');

CREATE FUNCTION integration.may_read() RETURNS boolean LANGUAGE sql STABLE SET search_path = pg_catalog AS $$
  SELECT app.current_principal() IS NULL OR app.authz_holds(app.current_principal(), 'integration.read')
$$;

-- ---- installations --------------------------------------------------------------------------------------------------------
CREATE TABLE app.integration_installation (
  tenant_id            uuid    NOT NULL REFERENCES platform.tenant (id),
  id                   uuid    NOT NULL DEFAULT gen_random_uuid(),
  connector            text    NOT NULL,
  version              integer NOT NULL,
  label                text    NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 80),
  state                text    NOT NULL DEFAULT 'configuration_required' CHECK (state IN ('configuration_required', 'validating',
                         'active', 'degraded', 'suspended', 'reauthentication_required', 'failed', 'decommissioned')),
  account              text    CHECK (account ~ '^[a-z0-9][a-z0-9-]{1,62}$'), -- one host label, never a URL
  -- names of secret files, never secrets. The name is bound to workspace, connector and account
  -- (<tenant>/<connector>.<account or default>.<name>), so that no installation can send a secret anywhere it was not issued for.
  credential_ref       text,
  webhook_secret_ref   text,
  sync_every_hours     integer CHECK (sync_every_hours BETWEEN 1 AND 168),
  revision             integer NOT NULL DEFAULT 1,
  consecutive_failures integer NOT NULL DEFAULT 0,
  blocked_until        timestamptz,
  last_error           text    CHECK (last_error ~ '^[a-z_]{1,40}$'),
  last_ok_at           timestamptz,
  created_by           uuid    NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (connector, version) REFERENCES integration.connector (connector, version),
  CHECK (credential_ref IS NULL OR (credential_ref ~ '^[a-z0-9-]{36}/[A-Za-z0-9_.-]{1,160}$' AND credential_ref !~ '\.\.'
         AND starts_with(credential_ref, tenant_id::text || '/' || connector || '.' || coalesce(account, 'default') || '.'))),
  CHECK (webhook_secret_ref IS NULL OR (webhook_secret_ref ~ '^[a-z0-9-]{36}/[A-Za-z0-9_.-]{1,160}$' AND webhook_secret_ref !~ '\.\.'
         AND starts_with(webhook_secret_ref, tenant_id::text || '/' || connector || '.' || coalesce(account, 'default') || '.')))
);
CREATE UNIQUE INDEX integration_label ON app.integration_installation (tenant_id, lower(label)) WHERE state <> 'decommissioned';

CREATE FUNCTION app.integration_installation_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who uuid := app.current_principal();
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'installation: never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF who IS NULL THEN
      RAISE EXCEPTION 'authorization denied: a connector is installed by a person' USING ERRCODE = '42501';
    END IF;
    PERFORM app.require('integration.manage');
    IF NOT EXISTS (SELECT 1 FROM integration.connector c WHERE c.connector = NEW.connector AND c.version = NEW.version AND c.state = 'approved') THEN
      RAISE EXCEPTION 'installation: that connector is not approved for installation' USING ERRCODE = '55000';
    END IF;
    NEW.state := CASE WHEN NEW.credential_ref IS NULL THEN 'configuration_required' ELSE 'validating' END;
    NEW.created_by := who;
    NEW.created_at := now();
    NEW.revision := 1;
    NEW.consecutive_failures := 0;
    NEW.blocked_until := NULL;
    NEW.last_error := NULL;
    NEW.last_ok_at := NULL;
    RETURN NEW;
  END IF;

  IF (NEW.tenant_id, NEW.id, NEW.connector, NEW.version, NEW.created_by, NEW.created_at)
     IS DISTINCT FROM (OLD.tenant_id, OLD.id, OLD.connector, OLD.version, OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'installation: immutable column' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'decommissioned' THEN
    RAISE EXCEPTION 'installation: decommissioned is final' USING ERRCODE = '55000';
  END IF;

  IF who IS NULL THEN -- the runner: health and what validation found, never configuration
    IF (NEW.label, NEW.account, NEW.credential_ref, NEW.webhook_secret_ref, NEW.sync_every_hours)
       IS DISTINCT FROM (OLD.label, OLD.account, OLD.credential_ref, OLD.webhook_secret_ref, OLD.sync_every_hours) THEN
      RAISE EXCEPTION 'authorization denied: configuration is changed by a person' USING ERRCODE = '42501';
    END IF;
    IF NEW.state <> OLD.state AND NOT (
         (OLD.state = 'validating' AND NEW.state IN ('active', 'failed', 'reauthentication_required'))
      OR (OLD.state = 'active' AND NEW.state IN ('degraded', 'reauthentication_required'))
      OR (OLD.state = 'degraded' AND NEW.state IN ('active', 'reauthentication_required'))) THEN
      RAISE EXCEPTION 'installation: % does not follow %', NEW.state, OLD.state USING ERRCODE = '55000';
    END IF;
  ELSE
    PERFORM app.require('integration.manage');
    NEW.last_ok_at := OLD.last_ok_at;
    -- a change of where to connect or with what must be proved again
    IF (NEW.account, NEW.credential_ref) IS DISTINCT FROM (OLD.account, OLD.credential_ref) AND NEW.state <> 'decommissioned' THEN
      NEW.state := CASE WHEN NEW.credential_ref IS NULL THEN 'configuration_required'
                        WHEN OLD.state = 'suspended' THEN 'suspended' ELSE 'validating' END;
    ELSIF NEW.state <> OLD.state AND NOT (NEW.state IN ('suspended', 'decommissioned')
          OR (NEW.state = 'validating' AND NEW.credential_ref IS NOT NULL)) THEN
      RAISE EXCEPTION 'installation: a person may not declare it %', NEW.state USING ERRCODE = '55000';
    END IF;
    IF NEW.state = 'validating' THEN
      NEW.consecutive_failures := 0;
      NEW.blocked_until := NULL;
      NEW.last_error := NULL;
    END IF;
  END IF;
  NEW.revision := OLD.revision + CASE WHEN (NEW.state, NEW.label, NEW.account, NEW.credential_ref, NEW.webhook_secret_ref, NEW.sync_every_hours)
    IS DISTINCT FROM (OLD.state, OLD.label, OLD.account, OLD.credential_ref, OLD.webhook_secret_ref, OLD.sync_every_hours) THEN 1 ELSE 0 END;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.integration_installation
  FOR EACH ROW EXECUTE FUNCTION app.integration_installation_guard();

-- ---- synchronisation -------------------------------------------------------------------------------------------------------
CREATE TABLE app.integration_sync (
  tenant_id       uuid    NOT NULL,
  id              uuid    NOT NULL DEFAULT gen_random_uuid(),
  installation_id uuid    NOT NULL,
  mode            text    NOT NULL CHECK (mode IN ('full', 'one')),
  target          text    CHECK (target ~ '^[A-Za-z0-9_-]{1,100}$'),
  state           text    NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'done', 'failed', 'cancelled')),
  cursor          text    CHECK (length(cursor) <= 2000), -- the checkpoint: where the next page starts
  pages           integer NOT NULL DEFAULT 0,
  records         integer NOT NULL DEFAULT 0,
  rejected        integer NOT NULL DEFAULT 0,
  attempts        integer NOT NULL DEFAULT 0, -- consecutive failures of the current page
  next_at         timestamptz NOT NULL DEFAULT now(),
  claimed_at      timestamptz,
  error           text    CHECK (error ~ '^[a-z_]{1,40}$'),
  created_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, installation_id) REFERENCES app.integration_installation (tenant_id, id),
  CHECK ((mode = 'one') = (target IS NOT NULL))
);
CREATE UNIQUE INDEX integration_sync_one_open ON app.integration_sync (tenant_id, installation_id, coalesce(target, ''))
  WHERE state IN ('queued', 'running');
CREATE INDEX integration_sync_due ON app.integration_sync (next_at) WHERE state IN ('queued', 'running');
CREATE INDEX integration_sync_recent ON app.integration_sync (tenant_id, installation_id, created_at);

CREATE FUNCTION app.integration_sync_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who uuid := app.current_principal();
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF who IS NOT NULL THEN
      PERFORM app.require('integration.manage');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM app.integration_installation i WHERE i.tenant_id = NEW.tenant_id AND i.id = NEW.installation_id
                     AND i.state IN ('active', 'degraded')) THEN
      RAISE EXCEPTION 'sync: the installation is not active' USING ERRCODE = '55000';
    END IF;
    NEW.state := 'queued';
    NEW.cursor := NULL;
    NEW.pages := 0; NEW.records := 0; NEW.rejected := 0; NEW.attempts := 0;
    NEW.created_at := now();
    RETURN NEW;
  END IF;
  IF OLD.state IN ('done', 'failed', 'cancelled') THEN
    RAISE EXCEPTION 'sync: it has ended' USING ERRCODE = '55000';
  END IF;
  IF (NEW.tenant_id, NEW.id, NEW.installation_id, NEW.mode, NEW.target, NEW.created_at)
     IS DISTINCT FROM (OLD.tenant_id, OLD.id, OLD.installation_id, OLD.mode, OLD.target, OLD.created_at) THEN
    RAISE EXCEPTION 'sync: immutable column' USING ERRCODE = '55000';
  END IF;
  IF who IS NOT NULL THEN
    PERFORM app.require('integration.manage');
    IF NEW.state <> 'cancelled' THEN
      RAISE EXCEPTION 'sync: a person may only cancel it' USING ERRCODE = '42501';
    END IF;
  END IF;
  NEW.finished_at := CASE WHEN NEW.state IN ('done', 'failed', 'cancelled') THEN now() END;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE ON app.integration_sync FOR EACH ROW EXECUTE FUNCTION app.integration_sync_guard();

-- ---- what the providers say ------------------------------------------------------------------------------------------------
-- Not the platform's customer truth: a record of what another system said, when, and through which mapping.
CREATE TABLE app.external_record (
  tenant_id         uuid    NOT NULL,
  installation_id   uuid    NOT NULL,
  external_id       text    NOT NULL CHECK (external_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  name              text    CHECK (length(name) <= 200),
  email             text    CHECK (length(email) <= 254),
  phone             text    CHECK (length(phone) <= 40),
  source_updated_at timestamptz,
  unmapped          text[]  NOT NULL DEFAULT '{}',
  content_sha256    text    NOT NULL CHECK (content_sha256 ~ '^[0-9a-f]{64}$'),
  mapping_version   integer NOT NULL DEFAULT 0, -- 0: the connector's built-in mapping
  first_seen        timestamptz NOT NULL DEFAULT now(),
  last_seen         timestamptz NOT NULL DEFAULT now(),
  missing_since     timestamptz,
  PRIMARY KEY (tenant_id, installation_id, external_id),
  FOREIGN KEY (tenant_id, installation_id) REFERENCES app.integration_installation (tenant_id, id)
);
CREATE INDEX external_record_email ON app.external_record (tenant_id, email) WHERE email IS NOT NULL;

CREATE FUNCTION app.external_record_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF app.current_principal() IS NOT NULL THEN
      PERFORM app.require('integration.manage');
    END IF;
    RETURN OLD;
  END IF;
  IF app.current_principal() IS NOT NULL THEN
    RAISE EXCEPTION 'authorization denied: records come from the provider, not from a person' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.external_record FOR EACH ROW EXECUTE FUNCTION app.external_record_guard();

-- ---- mappings: proposed by one person, approved by another ------------------------------------------------------------------
CREATE TABLE app.integration_mapping (
  tenant_id       uuid    NOT NULL,
  installation_id uuid    NOT NULL,
  version         integer NOT NULL,
  rules           jsonb   NOT NULL CHECK (jsonb_typeof(rules) = 'object' AND length(rules::text) <= 2000),
  state           text    NOT NULL DEFAULT 'proposed' CHECK (state IN ('proposed', 'approved', 'rejected', 'retired')),
  proposed_by     uuid    NOT NULL,
  decided_by      uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  decided_at      timestamptz,
  PRIMARY KEY (tenant_id, installation_id, version),
  FOREIGN KEY (tenant_id, installation_id) REFERENCES app.integration_installation (tenant_id, id)
);
CREATE UNIQUE INDEX integration_mapping_live ON app.integration_mapping (tenant_id, installation_id) WHERE state = 'approved';

CREATE FUNCTION app.integration_mapping_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog
AS $$
DECLARE
  who uuid := app.current_principal();
BEGIN
  IF TG_OP = 'DELETE' OR who IS NULL THEN
    RAISE EXCEPTION 'authorization denied: a mapping is decided by people and kept' USING ERRCODE = '42501';
  END IF;
  PERFORM app.require('integration.manage');
  IF TG_OP = 'INSERT' THEN
    NEW.state := 'proposed';
    NEW.proposed_by := who;
    NEW.decided_by := NULL;
    NEW.decided_at := NULL;
    NEW.created_at := now();
    NEW.version := 1 + coalesce((SELECT max(m.version) FROM app.integration_mapping m
                                  WHERE m.tenant_id = NEW.tenant_id AND m.installation_id = NEW.installation_id), 0);
    RETURN NEW;
  END IF;
  IF (NEW.tenant_id, NEW.installation_id, NEW.version, NEW.rules, NEW.proposed_by, NEW.created_at)
     IS DISTINCT FROM (OLD.tenant_id, OLD.installation_id, OLD.version, OLD.rules, OLD.proposed_by, OLD.created_at)
     OR NOT ((OLD.state = 'proposed' AND NEW.state IN ('approved', 'rejected')) OR (OLD.state = 'approved' AND NEW.state = 'retired')) THEN
    RAISE EXCEPTION 'mapping: not a permitted change' USING ERRCODE = '55000';
  END IF;
  IF NEW.state = 'approved' AND who = OLD.proposed_by THEN
    RAISE EXCEPTION 'authorization denied: a mapping is approved by someone else' USING ERRCODE = '42501';
  END IF;
  NEW.decided_by := who;
  NEW.decided_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON app.integration_mapping FOR EACH ROW EXECUTE FUNCTION app.integration_mapping_guard();

-- ---- webhooks: that something was said, and about whom. The body is not kept. ----------------------------------------------
CREATE TABLE app.integration_webhook (
  tenant_id       uuid    NOT NULL,
  installation_id uuid    NOT NULL,
  digest          text    NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'), -- of the signed body: a repeat is one receipt
  external_id     text    CHECK (external_id ~ '^[A-Za-z0-9_-]{1,100}$'),
  state           text    NOT NULL DEFAULT 'received' CHECK (state IN ('received', 'applied', 'ignored')),
  received_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, installation_id, digest),
  FOREIGN KEY (tenant_id, installation_id) REFERENCES app.integration_installation (tenant_id, id)
);
CREATE INDEX integration_webhook_waiting ON app.integration_webhook (tenant_id, received_at) WHERE state = 'received';
CREATE INDEX integration_webhook_recent ON app.integration_webhook (tenant_id, installation_id, received_at);

-- ---- isolation -------------------------------------------------------------------------------------------------------------
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['integration_installation', 'integration_sync', 'external_record', 'integration_mapping', 'integration_webhook'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON app.%I TO mr_app
      USING (tenant_id = app.current_tenant() AND (SELECT integration.may_read())) WITH CHECK (tenant_id = app.current_tenant())', t);
  END LOOP;
END
$$;
CREATE POLICY ingress_route ON app.integration_installation FOR SELECT TO mr_ingress USING (true);
CREATE POLICY ingress_isolation ON app.integration_webhook TO mr_ingress
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());
CREATE POLICY runner_read ON app.integration_installation FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY runner_read ON app.integration_sync FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY runner_read ON app.integration_webhook FOR SELECT TO mr_maintenance USING (true);

INSERT INTO events.event_type (type, version, owner, category, classification, publisher_role)
VALUES ('integration.record_changed', 1, 'integration', 'domain', 'internal', 'mr_app');

RESET ROLE;

GRANT SELECT ON integration.connector TO mr_app, mr_ingress, mr_platform;
GRANT UPDATE (state, verified_against) ON integration.connector TO mr_platform;
REVOKE ALL ON app.integration_installation, app.integration_sync, app.external_record, app.integration_mapping,
  app.integration_webhook FROM PUBLIC;
GRANT SELECT, INSERT (tenant_id, connector, version, label, account, credential_ref, webhook_secret_ref, sync_every_hours, created_by),
  UPDATE (state, label, account, credential_ref, webhook_secret_ref, sync_every_hours, consecutive_failures, blocked_until, last_error, last_ok_at)
  ON app.integration_installation TO mr_app;
GRANT SELECT, INSERT (tenant_id, installation_id, mode, target),
  UPDATE (state, cursor, pages, records, rejected, attempts, next_at, claimed_at, error) ON app.integration_sync TO mr_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON app.external_record TO mr_app;
GRANT SELECT, INSERT (tenant_id, installation_id, version, rules, proposed_by), UPDATE (state) ON app.integration_mapping TO mr_app;
GRANT SELECT, UPDATE (state) ON app.integration_webhook TO mr_app;
GRANT SELECT (tenant_id, id, connector, version, state, webhook_secret_ref) ON app.integration_installation TO mr_ingress;
GRANT SELECT, INSERT (tenant_id, installation_id, digest, external_id, state) ON app.integration_webhook TO mr_ingress;
GRANT SELECT (tenant_id, id, state, sync_every_hours, blocked_until, last_ok_at) ON app.integration_installation TO mr_maintenance;
GRANT SELECT (tenant_id, installation_id, state, next_at, created_at, finished_at, mode) ON app.integration_sync TO mr_maintenance;
GRANT SELECT (tenant_id, state, received_at) ON app.integration_webhook TO mr_maintenance;

-- ---- evidence (Phase 19) ---------------------------------------------------------------------------------------------------
INSERT INTO ledger.producer (code, class, authority, ref_columns, execution_column, workflow_column, time_column, fields, hashed) VALUES
  ('integration.installation', 'governance', 'system_record', '{id,revision}', NULL, NULL, NULL,
    '{connector,version,state,account,credential_ref,webhook_secret_ref,last_error,created_by}', '{label}'),
  ('integration.mapping', 'governance', 'human_assertion', '{installation_id,version}', NULL, NULL, NULL,
    '{state,proposed_by,decided_by}', '{rules}'),
  ('integration.sync', 'execution', 'system_record', '{id}', NULL, NULL, NULL,
    '{installation_id,mode,state,pages,records,rejected,error}', '{}');
CREATE TRIGGER zz_evidence AFTER INSERT ON app.integration_installation FOR EACH ROW EXECUTE FUNCTION ledger.capture('integration.installation');
CREATE TRIGGER zz_evidence_change AFTER UPDATE ON app.integration_installation FOR EACH ROW
  WHEN (NEW.revision <> OLD.revision) EXECUTE FUNCTION ledger.capture('integration.installation');
CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE ON app.integration_mapping FOR EACH ROW EXECUTE FUNCTION ledger.capture('integration.mapping');
CREATE TRIGGER zz_evidence AFTER UPDATE ON app.integration_sync FOR EACH ROW
  WHEN (NEW.state IN ('done', 'failed', 'cancelled')) EXECUTE FUNCTION ledger.capture('integration.sync');
UPDATE ledger.producer p SET source = t.tgrelid::regclass FROM pg_catalog.pg_trigger t
  WHERE p.source IS NULL AND t.tgfoid = 'ledger.capture()'::regprocedure
    AND t.tgargs = convert_to(p.code, 'UTF8') || '\x00'::bytea;

COMMIT;
