-- migration: 002_tenant_registry
-- domain: tenancy (BC-01)
-- purpose: tenant registry with a database-enforced lifecycle; app.current_tenant() rejects unknown and non-active tenants; minimal tenant membership
-- compatibility: contract
-- recovery: forward-only: tokens for tenants that are not registered and active are now refused (fail closed). Register the tenant, then retry; do not restore the previous app.current_tenant()
-- tenant-impact: high
-- security-review: Phase 5 doc 02 additions approved by the owner 2026-12-20; independent review pending (Gate 18)
-- Phase 5 (docs/engineering/phase-5/01, 02): closes T-F01 (no tenant identity to reference), T-F02 (tenant state never checked, INV-019),
-- T-F13 (no jurisdiction or data_region) and part of T-F05 (no membership). Applied after 001 as a superuser by the isolation suites.
-- Design limits: no tenant rename or relocation yet (those columns are immutable); initial membership seeding and activation
-- prerequisites that depend on identity are Phase 6 work; nothing here deletes data, termination is a state.

CREATE ROLE mr_platform LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;

CREATE SCHEMA platform AUTHORIZATION mr_owner;
REVOKE ALL ON SCHEMA platform FROM PUBLIC;
GRANT USAGE ON SCHEMA platform TO mr_platform, mr_verifier;

SET ROLE mr_owner;

-- ---- registry ---------------------------------------------------------------------------------------------------------
CREATE TABLE platform.tenant (
  id                uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key   text        NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  display_name      text        NOT NULL CHECK (length(btrim(display_name)) > 0),
  jurisdiction      text        NOT NULL CHECK (jurisdiction ~ '^[A-Z]{2}$'),
  data_region       text        NOT NULL CHECK (data_region ~ '^[a-z0-9-]{2,32}$'),
  state             text        NOT NULL DEFAULT 'provisioning'
                    CHECK (state IN ('provisioning', 'provisioning_failed', 'active', 'suspended', 'terminating', 'terminated')),
  lifecycle_version integer     NOT NULL DEFAULT 1 CHECK (lifecycle_version >= 1),
  created_at        timestamptz NOT NULL DEFAULT now(),
  activated_at      timestamptz
);

CREATE TABLE platform.tenant_transition (
  from_state text NOT NULL,
  to_state   text NOT NULL,
  PRIMARY KEY (from_state, to_state)
);
INSERT INTO platform.tenant_transition (from_state, to_state) VALUES
  ('provisioning', 'active'), ('provisioning', 'provisioning_failed'),
  ('provisioning_failed', 'provisioning'), ('provisioning_failed', 'terminated'),
  ('active', 'suspended'), ('suspended', 'active'),
  ('active', 'terminating'), ('suspended', 'terminating'),
  ('terminating', 'terminated');

CREATE TABLE platform.tenant_lifecycle_event (
  seq               bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  tenant_id         uuid        NOT NULL REFERENCES platform.tenant (id),
  from_state        text,
  to_state          text        NOT NULL,
  lifecycle_version integer     NOT NULL,
  reason            text        NOT NULL CHECK (length(btrim(reason)) > 0),
  actor             text        NOT NULL,
  at                timestamptz NOT NULL DEFAULT now()
);

CREATE FUNCTION platform.tenant_created() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, platform
AS $$
BEGIN
  INSERT INTO platform.tenant_lifecycle_event (tenant_id, from_state, to_state, lifecycle_version, reason, actor)
  VALUES (NEW.id, NULL, NEW.state, NEW.lifecycle_version, 'provisioned', session_user);
  RETURN NEW;
END
$$;

CREATE FUNCTION platform.tenant_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog, platform
AS $$
DECLARE
  why text := btrim(coalesce(current_setting('platform.reason', true), ''));
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'tenant: rows are never deleted' USING ERRCODE = '55000';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.display_name IS DISTINCT FROM OLD.display_name OR NEW.jurisdiction IS DISTINCT FROM OLD.jurisdiction
     OR NEW.data_region IS DISTINCT FROM OLD.data_region OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'tenant: immutable column' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM platform.tenant_transition t WHERE t.from_state = OLD.state AND t.to_state = NEW.state) THEN
    RAISE EXCEPTION 'tenant: transition not allowed' USING ERRCODE = '55000';
  END IF;
  IF NEW.lifecycle_version IS DISTINCT FROM OLD.lifecycle_version + 1 THEN
    RAISE EXCEPTION 'tenant: version must increase by one' USING ERRCODE = '55000';
  END IF;
  IF why = '' THEN
    RAISE EXCEPTION 'tenant: reason required' USING ERRCODE = '55000';
  END IF;
  NEW.activated_at := CASE WHEN NEW.state = 'active' THEN coalesce(OLD.activated_at, statement_timestamp())
                           ELSE OLD.activated_at END;
  INSERT INTO platform.tenant_lifecycle_event (tenant_id, from_state, to_state, lifecycle_version, reason, actor)
  VALUES (NEW.id, OLD.state, NEW.state, NEW.lifecycle_version, why, session_user);
  RETURN NEW;
END
$$;

CREATE FUNCTION platform.tenant_event_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'tenant event: append only' USING ERRCODE = '55000';
END
$$;

CREATE TRIGGER tenant_created AFTER INSERT ON platform.tenant
  FOR EACH ROW EXECUTE FUNCTION platform.tenant_created();
CREATE TRIGGER tenant_guard BEFORE UPDATE OR DELETE ON platform.tenant
  FOR EACH ROW EXECUTE FUNCTION platform.tenant_guard();
CREATE TRIGGER tenant_event_guard BEFORE UPDATE OR DELETE ON platform.tenant_lifecycle_event
  FOR EACH ROW EXECUTE FUNCTION platform.tenant_event_guard();

-- Idempotent provisioning. A repeated request returns the same tenant; the same key with other attributes is an error.
CREATE FUNCTION platform.provision_tenant(p_key text, p_name text, p_jurisdiction text, p_region text) RETURNS uuid
LANGUAGE plpgsql SET search_path = pg_catalog, platform
AS $$
DECLARE
  found platform.tenant%ROWTYPE;
BEGIN
  INSERT INTO platform.tenant (idempotency_key, display_name, jurisdiction, data_region)
  VALUES (p_key, p_name, p_jurisdiction, p_region)
  ON CONFLICT (idempotency_key) DO NOTHING;
  SELECT * INTO found FROM platform.tenant t WHERE t.idempotency_key = p_key;
  IF found.display_name IS DISTINCT FROM p_name OR found.jurisdiction IS DISTINCT FROM p_jurisdiction
     OR found.data_region IS DISTINCT FROM p_region THEN
    RAISE EXCEPTION 'tenant: idempotency key reused with different attributes' USING ERRCODE = '23505';
  END IF;
  RETURN found.id;
END
$$;

-- Validated transition with optimistic concurrency: the caller names the version it saw.
CREATE FUNCTION platform.transition_tenant(p_id uuid, p_to text, p_reason text, p_expected_version integer) RETURNS integer
LANGUAGE plpgsql SET search_path = pg_catalog, platform
AS $$
DECLARE
  v integer;
BEGIN
  PERFORM set_config('platform.reason', coalesce(p_reason, ''), true);
  UPDATE platform.tenant t SET state = p_to, lifecycle_version = t.lifecycle_version + 1
  WHERE t.id = p_id AND t.lifecycle_version = p_expected_version
  RETURNING t.lifecycle_version INTO v;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenant: unknown or stale version' USING ERRCODE = '40001';
  END IF;
  RETURN v;
END
$$;

-- ---- membership (tenant-owned, row security forced) -----------------------------------------------------------------
CREATE TABLE app.membership (
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  principal_id uuid        NOT NULL,
  status       text        NOT NULL DEFAULT 'invited' CHECK (status IN ('invited', 'active', 'suspended', 'revoked')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, principal_id)
);
ALTER TABLE app.membership ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.membership FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.membership TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());

CREATE FUNCTION app.membership_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.principal_id IS DISTINCT FROM OLD.principal_id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'membership: immutable column' USING ERRCODE = '55000';
  END IF;
  IF OLD.status = 'revoked' THEN
    RAISE EXCEPTION 'membership: revoked is final' USING ERRCODE = '55000';
  END IF;
  IF (OLD.status, NEW.status) NOT IN (('invited', 'active'), ('invited', 'revoked'), ('active', 'suspended'),
                                      ('active', 'revoked'), ('suspended', 'active'), ('suspended', 'revoked')) THEN
    RAISE EXCEPTION 'membership: transition not allowed' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER membership_guard BEFORE UPDATE ON app.membership
  FOR EACH ROW EXECUTE FUNCTION app.membership_guard();

RESET ROLE;

-- ---- grants: least privilege --------------------------------------------------------------------------------------------
REVOKE ALL ON platform.tenant, platform.tenant_transition, platform.tenant_lifecycle_event FROM PUBLIC;
GRANT SELECT ON platform.tenant, platform.tenant_transition, platform.tenant_lifecycle_event TO mr_platform;
GRANT INSERT (idempotency_key, display_name, jurisdiction, data_region) ON platform.tenant TO mr_platform;
GRANT UPDATE (state, lifecycle_version) ON platform.tenant TO mr_platform;
GRANT INSERT ON platform.tenant_lifecycle_event TO mr_platform;
GRANT SELECT (id, state) ON platform.tenant TO mr_verifier;

REVOKE ALL ON FUNCTION platform.provision_tenant(text, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION platform.transition_tenant(uuid, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION platform.provision_tenant(text, text, text, text) TO mr_platform;
GRANT EXECUTE ON FUNCTION platform.transition_tenant(uuid, text, text, integer) TO mr_platform;

-- Runtime sees only its own membership rows; a new membership always starts as invited (identity decides the rest in Phase 6).
GRANT SELECT ON app.membership TO mr_app;
GRANT INSERT (tenant_id, principal_id) ON app.membership TO mr_app;
GRANT UPDATE (status) ON app.membership TO mr_app;

-- ---- the context function now also requires a registered, active tenant ------------------------------------------------
SET ROLE mr_verifier;
CREATE FUNCTION app_verify.verify_active_tenant(token text) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  tenant uuid;
  current_state text;
BEGIN
  tenant := app_verify.verify_tenant(token);
  SELECT t.state INTO current_state FROM platform.tenant t WHERE t.id = tenant;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'tenant rejected: unknown' USING ERRCODE = '28000';
  END IF;
  IF current_state <> 'active' THEN
    RAISE EXCEPTION 'tenant rejected: not-active' USING ERRCODE = '28000';
  END IF;
  RETURN tenant;
END
$$;
RESET ROLE;

REVOKE ALL ON FUNCTION app_verify.verify_active_tenant(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app_verify.verify_active_tenant(text) TO mr_app, mr_owner;

SET ROLE mr_owner;
CREATE OR REPLACE FUNCTION app.current_tenant() RETURNS uuid LANGUAGE sql STABLE
AS $$ SELECT app_verify.verify_active_tenant(current_setting('app.tenant_token', true)) $$;
RESET ROLE;
