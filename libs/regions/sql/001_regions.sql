-- migration: 001_regions
-- domain: regions
-- purpose: Phase 29. Regional cells: one database serves one region. A registry of regions, versioned residency profiles,
--   an authoritative workspace-to-region assignment, and refusal of a workspace that does not live here.
-- compatibility: expand
-- recovery: forward-only: restore the previous body of app_verify.verify_active_tenant; drop the residency_ai trigger
-- tenant-impact: high
-- security-review: not yet reviewed. Replaces the body of the function every row-security policy depends on.
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires tenant-context 002, events 001, ai-runtime 001. Applied as a superuser. One transaction.

BEGIN;

SET ROLE mr_owner;

CREATE TABLE platform.region (
  id           text        NOT NULL PRIMARY KEY CHECK (id ~ '^[a-z]{2}(-[a-z0-9]+){1,3}$'),
  location     text        NOT NULL CHECK (length(btrim(location)) BETWEEN 2 AND 100),
  state        text        NOT NULL DEFAULT 'provisioning' CHECK (state IN
    ('provisioning', 'validating', 'active', 'degraded', 'maintenance', 'draining', 'disabled', 'decommissioned')),
  evidence     text        CHECK (length(btrim(evidence)) BETWEEN 20 AND 1000), -- what was checked before it was opened
  requested_by uuid        NOT NULL,
  approved_by  uuid,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform.residency_profile (
  key               text        NOT NULL CHECK (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  version           integer     NOT NULL CHECK (version >= 1),
  ai_regions        text[]      NOT NULL DEFAULT '{}', -- where a model may process; empty: no restriction
  external_delivery boolean     NOT NULL,              -- may events be delivered to addresses the workspace registers
  note              text        NOT NULL CHECK (length(btrim(note)) BETWEEN 10 AND 500),
  requested_by      uuid        NOT NULL,
  approved_by       uuid,
  PRIMARY KEY (key, version)
);

CREATE TABLE platform.deployment_region ( -- which region this database is; written once
  id       boolean     NOT NULL DEFAULT true PRIMARY KEY CHECK (id),
  region   text        NOT NULL REFERENCES platform.region (id),
  operator uuid        NOT NULL,
  db_user  name        NOT NULL DEFAULT session_user,
  at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE platform.tenant_region (
  id              uuid        NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  tenant_id       uuid        NOT NULL REFERENCES platform.tenant (id),
  region          text        NOT NULL REFERENCES platform.region (id),
  profile_key     text        NOT NULL,
  profile_version integer     NOT NULL,
  requested_by    uuid        NOT NULL,
  approved_by     uuid,
  approved_at     timestamptz,
  superseded_at   timestamptz,
  FOREIGN KEY (profile_key, profile_version) REFERENCES platform.residency_profile (key, version)
);
CREATE UNIQUE INDEX tenant_region_current ON platform.tenant_region (tenant_id) WHERE approved_at IS NOT NULL AND superseded_at IS NULL;

RESET ROLE;

REVOKE ALL ON platform.region, platform.residency_profile, platform.deployment_region, platform.tenant_region FROM PUBLIC;
GRANT SELECT, INSERT ON platform.region, platform.residency_profile, platform.deployment_region, platform.tenant_region TO mr_platform;
GRANT UPDATE (state, evidence, approved_by) ON platform.region TO mr_platform;
GRANT UPDATE (approved_by) ON platform.residency_profile, platform.tenant_region TO mr_platform;
GRANT SELECT ON platform.region, platform.deployment_region, platform.tenant_region TO mr_verifier;

CREATE FUNCTION platform.region_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'region: never removed; decommission it' USING ERRCODE = '55000';
  END IF;
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN
    PERFORM events.authenticate_operator(NEW.requested_by);
    NEW.state := 'provisioning'; NEW.approved_by := NULL; NEW.evidence := NULL;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.location <> OLD.location OR NEW.requested_by <> OLD.requested_by THEN
    RAISE EXCEPTION 'region: immutable column' USING ERRCODE = '55000';
  END IF;
  -- every change names who makes it in approved_by
  PERFORM events.authenticate_operator(NEW.approved_by);
  IF NOT (OLD.state, NEW.state) IN (('provisioning', 'validating'), ('validating', 'active'), ('validating', 'provisioning'),
      ('active', 'degraded'), ('active', 'maintenance'), ('active', 'draining'), ('degraded', 'active'), ('degraded', 'draining'),
      ('degraded', 'disabled'), ('maintenance', 'active'), ('draining', 'active'), ('draining', 'disabled'), ('active', 'disabled'),
      ('disabled', 'validating'), ('disabled', 'decommissioned')) THEN
    RAISE EXCEPTION 'region: transition not allowed' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'validating' AND NEW.state = 'active' THEN
    IF NEW.evidence IS NULL THEN
      RAISE EXCEPTION 'region: say what was verified before opening it' USING ERRCODE = '22023';
    END IF;
    IF NEW.approved_by = OLD.requested_by THEN
      RAISE EXCEPTION 'region: opened by someone other than who registered it' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON platform.region FOR EACH ROW EXECUTE FUNCTION platform.region_guard();

CREATE FUNCTION platform.residency_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'residency: never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM events.authenticate_operator(NEW.requested_by);
    NEW.approved_by := NULL;
    RETURN NEW;
  END IF;
  IF OLD.approved_by IS NOT NULL THEN
    RAISE EXCEPTION 'residency: an approved version never changes' USING ERRCODE = '55000';
  END IF;
  PERFORM events.authenticate_operator(NEW.approved_by);
  IF NEW.approved_by = OLD.requested_by THEN
    RAISE EXCEPTION 'residency: approved by someone other than who asked' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON platform.residency_profile
  FOR EACH ROW EXECUTE FUNCTION platform.residency_guard();

CREATE TRIGGER operator_record BEFORE INSERT ON platform.deployment_region FOR EACH ROW EXECUTE FUNCTION events.operator_record();
CREATE TRIGGER append_only BEFORE UPDATE OR DELETE ON platform.deployment_region FOR EACH ROW EXECUTE FUNCTION events.append_only();

CREATE FUNCTION platform.tenant_region_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  here text;
  held platform.tenant_region;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'assignment: never removed' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM events.authenticate_operator(NEW.requested_by);
    NEW.approved_by := NULL; NEW.approved_at := NULL; NEW.superseded_at := NULL;
    RETURN NEW;
  END IF;
  IF pg_trigger_depth() > 1 AND OLD.superseded_at IS NULL AND NEW.superseded_at IS NOT NULL THEN
    RETURN NEW; -- the approval of a later one
  END IF;
  IF OLD.approved_by IS NOT NULL THEN
    RAISE EXCEPTION 'assignment: already approved' USING ERRCODE = '55000';
  END IF;
  PERFORM events.authenticate_operator(NEW.approved_by);
  IF NEW.approved_by = OLD.requested_by THEN
    RAISE EXCEPTION 'assignment: approved by someone other than who asked' USING ERRCODE = '42501';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('regions:' || OLD.tenant_id, 0));
  SELECT d.region INTO here FROM platform.deployment_region d;
  IF here IS NULL THEN
    RAISE EXCEPTION 'assignment: set the region of this deployment first' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM platform.region r WHERE r.id = OLD.region AND r.state = 'active') THEN
    RAISE EXCEPTION 'assignment: the region is not active' USING ERRCODE = '55000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM platform.residency_profile p
                 WHERE p.key = OLD.profile_key AND p.version = OLD.profile_version AND p.approved_by IS NOT NULL) THEN
    RAISE EXCEPTION 'assignment: the profile is not approved' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO held FROM platform.tenant_region t
    WHERE t.tenant_id = OLD.tenant_id AND t.approved_at IS NOT NULL AND t.superseded_at IS NULL FOR UPDATE;
  IF held.id IS NOT NULL AND held.region <> OLD.region THEN
    RAISE EXCEPTION 'assignment: moving a workspace between regions is not built' USING ERRCODE = '0A000';
  END IF;
  -- data already held here cannot be declared to live somewhere else
  IF OLD.region <> here AND (EXISTS (SELECT 1 FROM app.inbound_receipt x WHERE x.tenant_id = OLD.tenant_id)
       OR EXISTS (SELECT 1 FROM app.support_case x WHERE x.tenant_id = OLD.tenant_id)
       OR EXISTS (SELECT 1 FROM app.customer_entity x WHERE x.tenant_id = OLD.tenant_id)) THEN
    RAISE EXCEPTION 'assignment: this workspace holds data here; it must be moved first' USING ERRCODE = '55000';
  END IF;
  IF held.id IS NOT NULL THEN
    UPDATE platform.tenant_region SET superseded_at = now() WHERE id = held.id;
  END IF;
  NEW.approved_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE INSERT OR UPDATE OR DELETE ON platform.tenant_region
  FOR EACH ROW EXECUTE FUNCTION platform.tenant_region_guard();

-- The chokepoint: app.current_tenant() calls this, so every row-security policy refuses a workspace assigned to another
-- region, or to a disabled one. An unassigned workspace is served as before. CREATE OR REPLACE keeps owner and grants.
CREATE OR REPLACE FUNCTION app_verify.verify_active_tenant(token text) RETURNS uuid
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
  IF EXISTS (SELECT 1 FROM platform.tenant_region a JOIN platform.region r ON r.id = a.region
             WHERE a.tenant_id = tenant AND a.approved_at IS NOT NULL AND a.superseded_at IS NULL
               AND (r.state IN ('disabled', 'decommissioned')
                    OR a.region IS DISTINCT FROM (SELECT d.region FROM platform.deployment_region d))) THEN
    RAISE EXCEPTION 'tenant rejected: not-resident' USING ERRCODE = '28000';
  END IF;
  RETURN tenant;
END
$$;

CREATE FUNCTION platform.profile_of(p_tenant uuid) RETURNS platform.residency_profile
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT p.* FROM platform.tenant_region a
  JOIN platform.residency_profile p ON p.key = a.profile_key AND p.version = a.profile_version
  WHERE a.tenant_id = p_tenant AND a.approved_at IS NOT NULL AND a.superseded_at IS NULL
$$;
REVOKE ALL ON FUNCTION platform.profile_of(uuid) FROM PUBLIC;

-- what the model router filters on, and what a workspace is shown about itself
CREATE FUNCTION app.residency() RETURNS TABLE (region text, profile text, ai_regions text[], external_delivery boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
  SELECT a.region, a.profile_key || ' v' || a.profile_version, p.ai_regions, p.external_delivery
  FROM platform.tenant_region a
  JOIN platform.residency_profile p ON p.key = a.profile_key AND p.version = a.profile_version
  WHERE a.tenant_id = app.current_tenant() AND a.approved_at IS NOT NULL AND a.superseded_at IS NULL
$$;
REVOKE ALL ON FUNCTION app.residency() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.residency() TO mr_app;

-- whatever the router chose, no request is reserved for a model outside the workspace's regions; an unknown region is outside
CREATE FUNCTION app.residency_ai_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE allowed text[];
BEGIN
  allowed := (platform.profile_of(NEW.tenant_id)).ai_regions;
  IF coalesce(cardinality(allowed), 0) > 0
     AND NOT EXISTS (SELECT 1 FROM ai.model m WHERE m.id = NEW.model AND m.region = ANY (allowed)) THEN
    RAISE EXCEPTION 'residency: this model does not process in an allowed region' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER residency_ai BEFORE INSERT ON app.ai_attempt FOR EACH ROW EXECUTE FUNCTION app.residency_ai_guard();

COMMIT;
