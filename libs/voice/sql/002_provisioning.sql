-- migration: 002_provisioning
-- domain: voice
-- purpose: MR-VCE Phase 2. A workspace's voice environment, its provider configurations, its voice resources and the durable
--   operations that provision them. Holds credential references, never credentials. No telephony.
-- compatibility: expand
-- recovery: forward-only: suspend with platform.voice_enable(..., p_suspended => true, ...)
-- tenant-impact: high
-- security-review: not yet reviewed. SECURITY DEFINER functions write every table; it adds a gate on app.voice_session.
-- index-lock-ack: indexes are on tables created in this migration and still empty
-- Requires voice 001, commercial 001 and 002. Applied as a superuser. One transaction.

BEGIN;

INSERT INTO identity.permission (code, description, requires_mfa) VALUES
  ('voice.manage', 'Provision voice, and manage its providers and resources', true);
INSERT INTO identity.role_permission (role, permission) VALUES ('tenant_admin', 'voice.manage');

-- how many voice resources a plan includes; a limit of nought means voice is not in the plan
INSERT INTO commercial.entitlement_kind (key, kind, enforceable, unit, counted)
VALUES ('voice_resources', 'count', true, 'resource', 'a voice resource is active or suspended');

INSERT INTO events.event_type (type, version, owner, category, classification, publisher_role) VALUES
  ('voice.environment_changed', 1, 'voice', 'domain', 'confidential', 'mr_app'),
  ('voice.provisioning_changed', 1, 'voice', 'domain', 'confidential', 'mr_app');

CREATE TABLE platform.voice_lifecycle (
  kind text NOT NULL CHECK (kind IN ('environment', 'resource', 'provider_config', 'operation')),
  from_state text NOT NULL, to_state text NOT NULL, PRIMARY KEY (kind, from_state, to_state)
);
INSERT INTO platform.voice_lifecycle
SELECT k, f, t FROM (VALUES
  ('environment', 'provisioning',     ARRAY['ready', 'failed']),
  ('environment', 'failed',           ARRAY['provisioning', 'deprovisioning']),
  ('environment', 'ready',            ARRAY['active', 'deprovisioning']),
  ('environment', 'active',           ARRAY['suspended', 'deprovisioning']),
  ('environment', 'suspended',        ARRAY['active', 'deprovisioning']),
  ('environment', 'deprovisioning',   ARRAY['deprovisioned']),
  ('environment', 'deprovisioned',    ARRAY['provisioning']),
  ('resource',    'requested',        ARRAY['registered', 'revoked']),
  ('resource',    'registered',       ARRAY['validated', 'unavailable', 'revoked']),
  ('resource',    'validated',        ARRAY['active', 'unavailable', 'revoked']),
  ('resource',    'active',           ARRAY['suspended', 'unavailable', 'revoked']),
  ('resource',    'suspended',        ARRAY['active', 'unavailable', 'revoked']),
  ('resource',    'unavailable',      ARRAY['validated', 'revoked']),
  ('provider_config', 'draft',        ARRAY['valid', 'revoked']),
  ('provider_config', 'valid',        ARRAY['draft', 'active', 'revoked']),
  ('provider_config', 'active',       ARRAY['draft', 'suspended', 'revoked']),
  ('provider_config', 'suspended',    ARRAY['draft', 'active', 'revoked']),
  ('operation',   'requested',        ARRAY['running', 'cancelled']),
  ('operation',   'running',          ARRAY['requested', 'succeeded', 'failed', 'reconciliation_required']),
  ('operation',   'reconciliation_required', ARRAY['requested', 'failed'])
) AS x (k, f, ts), LATERAL unnest(ts) AS t;

GRANT REFERENCES ON platform.voice_provider TO mr_owner;
SET ROLE mr_owner;

CREATE TABLE app.voice_environment (
  tenant_id         uuid        NOT NULL PRIMARY KEY REFERENCES platform.tenant (id), -- one a workspace
  id                uuid        NOT NULL DEFAULT gen_random_uuid(),
  state             text        NOT NULL CHECK (state IN ('provisioning', 'ready', 'active', 'suspended', 'failed',
                                'deprovisioning', 'deprovisioned')),
  state_version     integer     NOT NULL DEFAULT 1,
  announced         integer     NOT NULL DEFAULT 0,
  suspension_reason text        CHECK (length(suspension_reason) <= 300),
  policy_version    integer,    -- the voice settings in force when it was activated
  created_by        uuid        NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  changed_at        timestamptz NOT NULL DEFAULT now()
);

-- A workspace's use of one provider. The credential is a file the secret store holds; only its name is here, and the name
-- must be the workspace's own, so that no workspace can point at another's secret.
CREATE TABLE app.voice_provider_config (
  tenant_id             uuid        NOT NULL REFERENCES platform.tenant (id),
  id                    uuid        NOT NULL DEFAULT gen_random_uuid(),
  provider              text        NOT NULL REFERENCES platform.voice_provider (code),
  region                text        NOT NULL CHECK (region ~ '^[a-z0-9-]{2,40}$'),
  credential_ref        text        NOT NULL,
  credential_expires_at timestamptz,
  state                 text        NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'valid', 'active', 'suspended', 'revoked')),
  version               integer     NOT NULL DEFAULT 1,
  check_status          text        NOT NULL DEFAULT 'unchecked' CHECK (check_status IN ('unchecked', 'valid',
                                    'authentication_failed', 'unreachable', 'expired')),
  checked_at            timestamptz,
  changed_by            uuid        NOT NULL,
  changed_at            timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  CHECK (credential_ref ~ '^[a-z0-9-]{36}/voice\.[A-Za-z0-9_.-]{1,160}$' AND credential_ref !~ '\.\.'
         AND starts_with(credential_ref, tenant_id::text || '/voice.' || provider || '.'))
);
CREATE UNIQUE INDEX voice_provider_config_live ON app.voice_provider_config (tenant_id, provider, region) WHERE state <> 'revoked';

CREATE TABLE app.voice_resource (
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  id           uuid        NOT NULL DEFAULT gen_random_uuid(),
  type         text        NOT NULL CHECK (type IN ('telephone_number', 'provider_account', 'telephony_connection', 'sip_trunk',
                           'voice_application', 'speech_configuration', 'routing_configuration', 'regional_resource',
                           'enterprise_integration')),
  ownership    text        NOT NULL CHECK (ownership IN ('tenant_owned', 'platform_allocated', 'provider_managed',
                           'customer_connected')),
  provider     text        NOT NULL REFERENCES platform.voice_provider (code),
  config_id    uuid,
  region       text        NOT NULL CHECK (region ~ '^[a-z0-9-]{2,40}$'),
  external_ref text        CHECK (external_ref ~ '^[A-Za-z0-9._:+-]{4,128}$'),
  state        text        NOT NULL DEFAULT 'requested' CHECK (state IN ('requested', 'registered', 'validated', 'active',
                           'suspended', 'unavailable', 'revoked')),
  version      integer     NOT NULL DEFAULT 1,
  validated_at timestamptz,
  created_by   uuid,       -- NULL: allocated by the platform
  created_at   timestamptz NOT NULL DEFAULT now(),
  changed_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, config_id) REFERENCES app.voice_provider_config (tenant_id, id),
  CHECK (state IN ('requested', 'revoked') OR external_ref IS NOT NULL)
);
-- a number or account in use belongs to one workspace
CREATE UNIQUE INDEX voice_resource_live ON app.voice_resource (provider, external_ref) WHERE state IN ('active', 'suspended');

CREATE TABLE app.voice_provisioning (
  tenant_id       uuid        NOT NULL REFERENCES platform.tenant (id),
  id              uuid        NOT NULL DEFAULT gen_random_uuid(),
  kind            text        NOT NULL CHECK (kind IN ('environment', 'create_resource', 'validate_resource', 'revoke_resource',
                              'check_provider', 'deprovision')),
  target          uuid,       -- the resource or provider configuration
  request_key     text        NOT NULL CHECK (request_key ~ '^[A-Za-z0-9._:-]{8,128}$'),
  fingerprint     text        NOT NULL,
  actor           uuid,       -- NULL: the platform's own revalidation
  state           text        NOT NULL DEFAULT 'requested' CHECK (state IN ('requested', 'running', 'succeeded', 'failed',
                              'reconciliation_required', 'cancelled')),
  state_version   integer     NOT NULL DEFAULT 1,
  announced       integer     NOT NULL DEFAULT 0,
  step            text        CHECK (step ~ '^[a-z_]{2,40}$'),
  attempts        integer     NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  lease_until     timestamptz,
  failure         text        CHECK (failure ~ '^[a-z_]{2,60}$'),
  correlation_id  uuid        NOT NULL DEFAULT gen_random_uuid(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  progressed_at   timestamptz NOT NULL DEFAULT now(),
  completed_at    timestamptz,
  PRIMARY KEY (tenant_id, id),
  UNIQUE (tenant_id, request_key)
);
-- one operation at a time on one thing
CREATE UNIQUE INDEX voice_provisioning_open ON app.voice_provisioning (tenant_id, kind, coalesce(target, tenant_id))
  WHERE state IN ('requested', 'running', 'reconciliation_required');

CREATE TABLE app.voice_provisioning_step (
  tenant_id    uuid        NOT NULL,
  operation_id uuid        NOT NULL,
  seq          bigint      GENERATED ALWAYS AS IDENTITY,
  step         text        NOT NULL CHECK (step ~ '^[a-z_]{2,40}$'),
  outcome      text        NOT NULL CHECK (outcome IN ('started', 'done', 'failed', 'unknown')),
  at           timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, operation_id, seq),
  FOREIGN KEY (tenant_id, operation_id) REFERENCES app.voice_provisioning (tenant_id, id)
);

RESET ROLE;

ALTER TABLE app.voice_session ADD COLUMN policy_version integer;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['voice_environment', 'voice_provider_config', 'voice_resource', 'voice_provisioning',
                           'voice_provisioning_step'] LOOP
    EXECUTE format('ALTER TABLE app.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE app.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON app.%I FROM PUBLIC', t);
    EXECUTE format($p$CREATE POLICY readable ON app.%I FOR SELECT TO mr_app USING (tenant_id = app.current_tenant()
      AND app.decide('voice.read') IN ('ALLOW', 'REQUIRE_STEP_UP'))$p$, t);
  END LOOP;
END
$$;
-- the credential's name is nobody's business on the screen
GRANT SELECT ON app.voice_environment, app.voice_resource, app.voice_provisioning, app.voice_provisioning_step TO mr_app;
GRANT SELECT (tenant_id, id, provider, region, credential_expires_at, state, version, check_status, checked_at, changed_at)
  ON app.voice_provider_config TO mr_app;
GRANT SELECT (tenant_id, state, state_version, announced) ON app.voice_environment TO mr_maintenance;
GRANT SELECT (tenant_id, kind, state, state_version, announced, next_attempt_at, lease_until, progressed_at)
  ON app.voice_provisioning TO mr_maintenance;
GRANT SELECT (tenant_id, state, validated_at) ON app.voice_resource TO mr_maintenance;
GRANT SELECT (tenant_id, state, credential_expires_at) ON app.voice_provider_config TO mr_maintenance;
CREATE POLICY counted ON app.voice_environment FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY counted ON app.voice_provisioning FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY counted ON app.voice_resource FOR SELECT TO mr_maintenance USING (true);
CREATE POLICY counted ON app.voice_provider_config FOR SELECT TO mr_maintenance USING (true);

-- ---- lifecycle -----------------------------------------------------------------------------------------------------------
CREATE FUNCTION app.voice_lifecycle_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'voice: provisioning records are never removed' USING ERRCODE = '55000';
  END IF;
  IF NEW.tenant_id <> OLD.tenant_id THEN
    RAISE EXCEPTION 'voice: a record does not change workspace' USING ERRCODE = '55000';
  END IF;
  IF NEW.state IS DISTINCT FROM OLD.state AND NOT EXISTS (SELECT 1 FROM platform.voice_lifecycle x
       WHERE x.kind = TG_ARGV[0] AND x.from_state = OLD.state AND x.to_state = NEW.state) THEN
    RAISE EXCEPTION 'voice: % does not become %', OLD.state, NEW.state USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER guard BEFORE UPDATE OR DELETE ON app.voice_environment FOR EACH ROW EXECUTE FUNCTION app.voice_lifecycle_guard('environment');
CREATE TRIGGER guard BEFORE UPDATE OR DELETE ON app.voice_resource FOR EACH ROW EXECUTE FUNCTION app.voice_lifecycle_guard('resource');
CREATE TRIGGER guard BEFORE UPDATE OR DELETE ON app.voice_provider_config FOR EACH ROW EXECUTE FUNCTION app.voice_lifecycle_guard('provider_config');
CREATE TRIGGER guard BEFORE UPDATE OR DELETE ON app.voice_provisioning FOR EACH ROW EXECUTE FUNCTION app.voice_lifecycle_guard('operation');
CREATE TRIGGER sandbox_block BEFORE INSERT ON app.voice_resource FOR EACH ROW EXECUTE FUNCTION app.sandbox_block();

-- no call is opened or dialled unless the environment is active, and each remembers the settings it began under
CREATE FUNCTION app.voice_environment_gate() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app.voice_environment e WHERE e.tenant_id = NEW.tenant_id AND e.state = 'active') THEN
    RAISE EXCEPTION 'environment_not_active' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT app.config_active(c.tenant_id, c.id, 'production') INTO NEW.policy_version FROM app.config_definition c
    WHERE c.tenant_id = NEW.tenant_id AND c.kind = 'voice_policy' AND c.name = 'voice';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER environment_gate BEFORE INSERT ON app.voice_session FOR EACH ROW EXECUTE FUNCTION app.voice_environment_gate();
CREATE TRIGGER environment_gate_dial BEFORE UPDATE OF state ON app.voice_session FOR EACH ROW
  WHEN (OLD.state = 'created' AND NEW.state = 'initializing') EXECUTE FUNCTION app.voice_environment_gate();

-- ---- rules ---------------------------------------------------------------------------------------------------------------
-- NULL when the plan and the platform allow voice; otherwise why not. The commercial authority decides what is in a plan.
CREATE FUNCTION app.voice_refusal(p_tenant uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  e record;
  g platform.voice_tenant;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM platform.tenant t WHERE t.id = p_tenant AND t.state = 'active') THEN RETURN 'workspace_not_active'; END IF;
  SELECT * INTO g FROM platform.voice_tenant t WHERE t.tenant_id = p_tenant;
  IF NOT FOUND OR NOT g.enabled THEN RETURN 'voice_not_enabled'; END IF;
  IF g.suspended THEN RETURN 'voice_suspended'; END IF;
  SELECT * INTO e FROM commercial.effective(p_tenant, 'voice_resources');
  IF e.mode = 'hard' AND e.limit_value = 0 THEN
    RETURN CASE WHEN e.reason IN ('subscription_ended', 'subscription_suspended') THEN e.reason ELSE 'not_in_plan' END;
  END IF;
  RETURN NULL;
END
$$;

-- whether a call could be opened now, and every reason it could not. It changes nothing; voice_admit still decides.
CREATE FUNCTION app.voice_admission(p_direction text, p_provider text) RETURNS text[]
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant  uuid := app.current_tenant();
  reasons text[] := '{}';
  policy  jsonb;
BEGIN
  PERFORM app.require('voice.read');
  IF app.voice_refusal(tenant) IS NOT NULL THEN reasons := reasons || app.voice_refusal(tenant); END IF;
  IF NOT EXISTS (SELECT 1 FROM app.voice_environment e WHERE e.tenant_id = tenant AND e.state = 'active') THEN
    reasons := reasons || 'environment_not_active'::text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM platform.voice_provider p WHERE p.code = p_provider AND p.state = 'enabled' AND p.health <> 'down') THEN
    reasons := reasons || 'provider_unavailable'::text;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app.voice_provider_config c WHERE c.tenant_id = tenant AND c.provider = p_provider AND c.state = 'active') THEN
    reasons := reasons || 'provider_not_configured'::text;
  END IF;
  policy := app.voice_policy(tenant);
  IF policy IS NULL OR NOT coalesce((policy ->> p_direction)::boolean, false) THEN reasons := reasons || 'direction_not_allowed'::text; END IF;
  IF (SELECT count(*) FROM app.voice_session s WHERE s.tenant_id = tenant AND s.state NOT IN ('completed', 'failed', 'cancelled')
      AND (s.state <> 'unknown' OR s.progressed_at > now() - interval '4 hours'))
     >= coalesce((SELECT g.max_concurrent FROM platform.voice_tenant g WHERE g.tenant_id = tenant), 0) THEN
    reasons := reasons || 'capacity_allocated'::text;
  END IF;
  RETURN reasons;
END
$$;

-- One key, one operation. The caller holds the workspace's lock.
CREATE FUNCTION app.voice_operation_open(p_tenant uuid, p_key text, p_kind text, p_target uuid, p_print text, p_actor uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE o app.voice_provisioning;
BEGIN
  SELECT * INTO o FROM app.voice_provisioning x WHERE x.tenant_id = p_tenant AND x.request_key = p_key;
  IF FOUND THEN
    IF o.fingerprint <> p_print THEN
      RAISE EXCEPTION 'voice: that request key was used for something else' USING ERRCODE = '23505';
    END IF;
    RETURN o.id;
  END IF;
  INSERT INTO app.voice_provisioning (tenant_id, kind, target, request_key, fingerprint, actor)
  VALUES (p_tenant, p_kind, p_target, p_key, p_print, p_actor) RETURNING * INTO o;
  RETURN o.id;
END
$$;

CREATE FUNCTION app.voice_provision(p_key text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.current_tenant();
  why    text;
  env    app.voice_environment;
  made   uuid;
BEGIN
  PERFORM app.require('voice.manage');
  PERFORM pg_advisory_xact_lock(hashtextextended('voice:' || tenant::text, 0));
  SELECT x.id INTO made FROM app.voice_provisioning x WHERE x.tenant_id = tenant AND x.request_key = p_key AND x.kind = 'environment';
  IF made IS NOT NULL THEN RETURN made; END IF;
  why := app.voice_refusal(tenant);
  IF why IS NOT NULL THEN RAISE EXCEPTION '%', why USING ERRCODE = '55000'; END IF;
  SELECT * INTO env FROM app.voice_environment e WHERE e.tenant_id = tenant;
  IF NOT FOUND THEN
    INSERT INTO app.voice_environment (tenant_id, state, created_by) VALUES (tenant, 'provisioning', app.current_principal());
  ELSIF env.state IN ('failed', 'deprovisioned') THEN
    UPDATE app.voice_environment e SET state = 'provisioning', state_version = e.state_version + 1, changed_at = now()
    WHERE e.tenant_id = tenant;
  ELSE
    RAISE EXCEPTION 'voice: the environment is already %', env.state USING ERRCODE = '55000';
  END IF;
  RETURN app.voice_operation_open(tenant, p_key, 'environment', NULL, 'environment', app.current_principal());
END
$$;

-- activate, suspend and reactivate: what a person may do to the environment
CREATE FUNCTION app.voice_environment_set(p_version integer, p_state text, p_reason text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.current_tenant();
  env    app.voice_environment;
  why    text;
BEGIN
  PERFORM app.require('voice.manage');
  PERFORM pg_advisory_xact_lock(hashtextextended('voice:' || tenant::text, 0));
  SELECT * INTO env FROM app.voice_environment e WHERE e.tenant_id = tenant FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'voice: nothing is provisioned' USING ERRCODE = '22023'; END IF;
  IF env.state_version IS DISTINCT FROM p_version THEN
    RAISE EXCEPTION 'voice: the environment has moved on since you looked' USING ERRCODE = '40001';
  END IF;
  IF p_state NOT IN ('active', 'suspended') THEN
    RAISE EXCEPTION 'voice: a person can activate or suspend' USING ERRCODE = '22023';
  END IF;
  IF p_state = 'active' THEN
    why := app.voice_refusal(tenant);
    IF why IS NULL AND NOT EXISTS (SELECT 1 FROM app.voice_provider_config c JOIN platform.voice_provider p ON p.code = c.provider
         WHERE c.tenant_id = tenant AND c.state = 'active' AND p.category = 'telephony' AND p.state = 'enabled') THEN
      why := 'provider_not_configured';
    END IF;
    IF why IS NULL AND NOT EXISTS (SELECT 1 FROM app.voice_resource r WHERE r.tenant_id = tenant AND r.state = 'active'
         AND r.type IN ('telephone_number', 'sip_trunk', 'telephony_connection', 'enterprise_integration')) THEN
      why := 'no_telephony_resource';
    END IF;
    IF why IS NULL AND NOT coalesce((app.voice_policy(tenant) ->> 'inbound')::boolean
         OR (app.voice_policy(tenant) ->> 'outbound')::boolean, false) THEN
      why := 'no_published_settings';
    END IF;
    IF why IS NOT NULL THEN RAISE EXCEPTION '%', why USING ERRCODE = '55000'; END IF;
  ELSIF length(btrim(coalesce(p_reason, ''))) < 3 THEN
    RAISE EXCEPTION 'voice: say why' USING ERRCODE = '22023';
  END IF;
  UPDATE app.voice_environment e SET state = p_state, state_version = e.state_version + 1, changed_at = now(),
    suspension_reason = CASE WHEN p_state = 'suspended' THEN p_reason END,
    policy_version = (SELECT app.config_active(c.tenant_id, c.id, 'production') FROM app.config_definition c
                      WHERE c.tenant_id = tenant AND c.kind = 'voice_policy' AND c.name = 'voice')
  WHERE e.tenant_id = tenant;
  RETURN env.state_version + 1;
END
$$;

CREATE FUNCTION app.voice_provider_config_save(p_provider text, p_region text, p_credential text, p_expires timestamptz) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.current_tenant();
  made   uuid;
BEGIN
  PERFORM app.require('voice.manage');
  PERFORM pg_advisory_xact_lock(hashtextextended('voice:' || tenant::text, 0));
  IF NOT EXISTS (SELECT 1 FROM platform.voice_provider p WHERE p.code = p_provider AND p.state = 'enabled' AND p_region = ANY (p.regions)) THEN
    RAISE EXCEPTION 'provider_unavailable' USING ERRCODE = '55000';
  END IF;
  -- a new credential is a new version, to be checked again before it is used
  UPDATE app.voice_provider_config c SET credential_ref = p_credential, credential_expires_at = p_expires, state = 'draft',
    check_status = 'unchecked', checked_at = NULL, version = c.version + 1, changed_by = app.current_principal(), changed_at = now()
  WHERE c.tenant_id = tenant AND c.provider = p_provider AND c.region = p_region AND c.state <> 'revoked'
  RETURNING c.id INTO made;
  IF made IS NULL THEN
    INSERT INTO app.voice_provider_config (tenant_id, provider, region, credential_ref, credential_expires_at, changed_by)
    VALUES (tenant, p_provider, p_region, p_credential, p_expires, app.current_principal()) RETURNING id INTO made;
  END IF;
  RETURN made;
END
$$;

CREATE FUNCTION app.voice_provider_config_set(p_config uuid, p_version integer, p_state text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE c app.voice_provider_config;
BEGIN
  PERFORM app.require('voice.manage');
  SELECT * INTO c FROM app.voice_provider_config x WHERE x.tenant_id = app.current_tenant() AND x.id = p_config FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'voice: no such configuration' USING ERRCODE = '22023'; END IF;
  IF c.version IS DISTINCT FROM p_version THEN
    RAISE EXCEPTION 'voice: the configuration has changed since you looked' USING ERRCODE = '40001';
  END IF;
  IF p_state NOT IN ('active', 'suspended', 'revoked') THEN
    RAISE EXCEPTION 'voice: a person can activate, suspend or revoke' USING ERRCODE = '22023';
  END IF;
  IF p_state = 'active' AND (c.check_status <> 'valid' OR c.credential_expires_at <= now()) THEN
    RAISE EXCEPTION 'credential_not_valid' USING ERRCODE = '55000';
  END IF;
  UPDATE app.voice_provider_config x SET state = p_state, version = x.version + 1, changed_by = app.current_principal(),
    changed_at = now() WHERE x.tenant_id = c.tenant_id AND x.id = c.id;
END
$$;

-- A resource the workspace asks for. With a reference it already has, it is registered and checked; without one, the
-- provider is asked to make it. Platform-allocated resources are given by an operator, never asked into existence here.
CREATE FUNCTION app.voice_resource_request(p_key text, p_type text, p_ownership text, p_config uuid, p_external text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.current_tenant();
  c      app.voice_provider_config;
  r      uuid;
  print  text;
  kind   text := CASE WHEN p_external IS NULL THEN 'create_resource' ELSE 'validate_resource' END;
  why    text;
BEGIN
  PERFORM app.require('voice.manage');
  PERFORM pg_advisory_xact_lock(hashtextextended('voice:' || tenant::text, 0));
  print := encode(sha256(convert_to(concat_ws('|', 'resource', p_type, p_ownership, p_config, p_external), 'UTF8')), 'hex');
  SELECT x.target INTO r FROM app.voice_provisioning x WHERE x.tenant_id = tenant AND x.request_key = p_key AND x.fingerprint = print;
  IF r IS NOT NULL THEN RETURN r; END IF;
  IF p_ownership = 'platform_allocated' THEN
    RAISE EXCEPTION 'voice: the platform allocates that' USING ERRCODE = '42501';
  END IF;
  why := app.voice_refusal(tenant);
  IF why IS NOT NULL THEN RAISE EXCEPTION '%', why USING ERRCODE = '55000'; END IF;
  IF NOT EXISTS (SELECT 1 FROM app.voice_environment e WHERE e.tenant_id = tenant AND e.state IN ('ready', 'active', 'suspended')) THEN
    RAISE EXCEPTION 'environment_not_ready' USING ERRCODE = '55000';
  END IF;
  SELECT * INTO c FROM app.voice_provider_config x WHERE x.tenant_id = tenant AND x.id = p_config AND x.state = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'provider_not_configured' USING ERRCODE = '55000'; END IF;
  INSERT INTO app.voice_resource (tenant_id, type, ownership, provider, config_id, region, external_ref, state, created_by)
  VALUES (tenant, p_type, p_ownership, c.provider, c.id, c.region, p_external,
          CASE WHEN p_external IS NULL THEN 'requested' ELSE 'registered' END, app.current_principal()) RETURNING id INTO r;
  PERFORM app.voice_operation_open(tenant, p_key, kind, r, print, app.current_principal());
  RETURN r;
END
$$;

CREATE FUNCTION app.voice_resource_set(p_resource uuid, p_version integer, p_state text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.current_tenant();
  r      app.voice_resource;
  e      record;
  why    text;
BEGIN
  PERFORM app.require('voice.manage');
  PERFORM pg_advisory_xact_lock(hashtextextended('voice:' || tenant::text, 0));
  SELECT * INTO r FROM app.voice_resource x WHERE x.tenant_id = tenant AND x.id = p_resource FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'voice: no such resource' USING ERRCODE = '22023'; END IF;
  IF r.version IS DISTINCT FROM p_version THEN RAISE EXCEPTION 'voice: the resource has changed since you looked' USING ERRCODE = '40001'; END IF;
  IF p_state NOT IN ('active', 'suspended') THEN
    RAISE EXCEPTION 'voice: a person can activate or suspend; revoking is an operation' USING ERRCODE = '22023';
  END IF;
  IF p_state = 'active' THEN
    why := app.voice_refusal(tenant);
    IF why IS NOT NULL THEN RAISE EXCEPTION '%', why USING ERRCODE = '55000'; END IF;
    IF r.state = 'validated' THEN -- a suspended one already has its place
      SELECT * INTO e FROM commercial.effective(tenant, 'voice_resources');
      IF e.mode = 'hard' AND e.limit_value IS NOT NULL AND e.limit_value <=
         (SELECT count(*) FROM app.voice_resource x WHERE x.tenant_id = tenant AND x.state IN ('active', 'suspended')) THEN
        RAISE EXCEPTION 'resource_limit_reached' USING ERRCODE = '55000';
      END IF;
    END IF;
  END IF;
  BEGIN
    UPDATE app.voice_resource x SET state = p_state, version = x.version + 1, changed_at = now()
    WHERE x.tenant_id = tenant AND x.id = r.id;
  EXCEPTION WHEN unique_violation THEN -- says nothing about who has it
    RAISE EXCEPTION 'resource_unavailable' USING ERRCODE = '55000';
  END;
END
$$;

-- check a provider, check or revoke a resource, or take the environment down
CREATE FUNCTION app.voice_request(p_key text, p_kind text, p_target uuid DEFAULT NULL) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.current_tenant();
  made   uuid;
  print  text := concat_ws('|', p_kind, p_target);
BEGIN
  PERFORM app.require('voice.manage');
  PERFORM pg_advisory_xact_lock(hashtextextended('voice:' || tenant::text, 0));
  SELECT x.id INTO made FROM app.voice_provisioning x WHERE x.tenant_id = tenant AND x.request_key = p_key AND x.fingerprint = print;
  IF made IS NOT NULL THEN RETURN made; END IF;
  IF p_kind = 'check_provider' THEN
    IF NOT EXISTS (SELECT 1 FROM app.voice_provider_config c WHERE c.tenant_id = tenant AND c.id = p_target AND c.state <> 'revoked') THEN
      RAISE EXCEPTION 'voice: no such configuration' USING ERRCODE = '22023';
    END IF;
  ELSIF p_kind IN ('validate_resource', 'revoke_resource') THEN
    IF NOT EXISTS (SELECT 1 FROM app.voice_resource r WHERE r.tenant_id = tenant AND r.id = p_target AND r.state <> 'revoked') THEN
      RAISE EXCEPTION 'voice: no such resource' USING ERRCODE = '22023';
    END IF;
  ELSIF p_kind = 'deprovision' AND p_target IS NULL THEN
    -- nothing external is removed as a side effect: each resource is revoked first, on purpose
    IF EXISTS (SELECT 1 FROM app.voice_resource r WHERE r.tenant_id = tenant AND r.state <> 'revoked') THEN
      RAISE EXCEPTION 'resources_remain' USING ERRCODE = '55000';
    END IF;
    UPDATE app.voice_environment e SET state = 'deprovisioning', state_version = e.state_version + 1, changed_at = now()
    WHERE e.tenant_id = tenant;
    IF NOT FOUND THEN RAISE EXCEPTION 'voice: nothing is provisioned' USING ERRCODE = '22023'; END IF;
  ELSE
    RAISE EXCEPTION 'voice: no such request' USING ERRCODE = '22023';
  END IF;
  RETURN app.voice_operation_open(tenant, p_key, p_kind, p_target, print, app.current_principal());
END
$$;

-- a person's two answers to an operation that stopped: look again, or (if nothing was sent) call it off
CREATE FUNCTION app.voice_operation_set(p_operation uuid, p_action text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE o app.voice_provisioning;
BEGIN
  PERFORM app.require('voice.manage');
  SELECT * INTO o FROM app.voice_provisioning x WHERE x.tenant_id = app.current_tenant() AND x.id = p_operation FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'voice: no such operation' USING ERRCODE = '22023'; END IF;
  IF p_action = 'reconcile' AND o.state = 'reconciliation_required' THEN
    UPDATE app.voice_provisioning x SET state = 'requested', state_version = x.state_version + 1, attempts = 0,
      next_attempt_at = now(), progressed_at = now() WHERE x.tenant_id = o.tenant_id AND x.id = o.id;
  ELSIF p_action = 'abandon' AND o.state = 'reconciliation_required' THEN
    -- a person has looked at the provider and closes it; anything it did make is revoked as its own step
    UPDATE app.voice_provisioning x SET state = 'failed', state_version = x.state_version + 1, failure = 'abandoned',
      completed_at = now(), progressed_at = now() WHERE x.tenant_id = o.tenant_id AND x.id = o.id;
  ELSIF p_action = 'cancel' AND o.state = 'requested' AND o.kind IN ('create_resource', 'validate_resource', 'check_provider')
        AND NOT EXISTS (SELECT 1 FROM app.voice_provisioning_step s WHERE s.tenant_id = o.tenant_id AND s.operation_id = o.id) THEN
    UPDATE app.voice_provisioning x SET state = 'cancelled', state_version = x.state_version + 1, completed_at = now()
    WHERE x.tenant_id = o.tenant_id AND x.id = o.id;
  ELSE
    RAISE EXCEPTION 'voice: an operation that is % cannot %', o.state, p_action USING ERRCODE = '55000';
  END IF;
END
$$;

-- ---- the worker ----------------------------------------------------------------------------------------------------------
-- These run with a workspace token and no person: a person must not be able to report what a provider said.
CREATE FUNCTION app.voice_system() RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  IF app.current_principal() IS NOT NULL THEN RAISE EXCEPTION 'voice: only the platform does that' USING ERRCODE = '42501'; END IF;
  RETURN app.current_tenant();
END
$$;

CREATE FUNCTION app.voice_claim(p_lease_seconds integer DEFAULT 120)
RETURNS TABLE (id uuid, kind text, target uuid, correlation_id uuid, attempts integer, sent boolean, provider text, region text,
  type text, external_ref text, credential_ref text, created_here boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
DECLARE
  tenant uuid := app.voice_system();
  o      app.voice_provisioning;
BEGIN
  SELECT * INTO o FROM app.voice_provisioning x WHERE x.tenant_id = tenant
    AND ((x.state = 'requested' AND x.next_attempt_at <= now()) OR (x.state = 'running' AND x.lease_until < now()))
  ORDER BY x.next_attempt_at LIMIT 1 FOR UPDATE SKIP LOCKED;
  IF NOT FOUND THEN RETURN; END IF;
  IF o.state = 'running' THEN -- whoever held it is gone
    UPDATE app.voice_provisioning x SET state = 'requested', state_version = x.state_version + 1 WHERE x.tenant_id = tenant AND x.id = o.id;
  END IF;
  UPDATE app.voice_provisioning x SET state = 'running', state_version = x.state_version + 1, attempts = x.attempts + 1,
    lease_until = now() + make_interval(secs => p_lease_seconds), progressed_at = now() WHERE x.tenant_id = tenant AND x.id = o.id;
  RETURN QUERY
    SELECT o.id, o.kind, o.target, o.correlation_id, o.attempts + 1,
      -- may the provider already hold something from an earlier attempt? Only an outright refusal says no.
      coalesce((SELECT s.outcome <> 'failed' FROM app.voice_provisioning_step s WHERE s.tenant_id = tenant AND s.operation_id = o.id
                AND s.step = 'create' ORDER BY s.seq DESC LIMIT 1), false),
      coalesce(r.provider, c.provider), coalesce(r.region, c.region), r.type, r.external_ref, coalesce(c.credential_ref, rc.credential_ref),
      -- only what the platform made at the provider's is the platform's to release there
      EXISTS (SELECT 1 FROM app.voice_provisioning k WHERE k.tenant_id = tenant AND k.target = r.id AND k.kind = 'create_resource')
    FROM (SELECT 1) one
    LEFT JOIN app.voice_resource r ON r.tenant_id = tenant AND r.id = o.target
    LEFT JOIN app.voice_provider_config c ON c.tenant_id = tenant AND c.id = o.target
    LEFT JOIN app.voice_provider_config rc ON rc.tenant_id = tenant AND rc.id = r.config_id;
END
$$;

-- written, and committed, before anything is sent outside
CREATE FUNCTION app.voice_step(p_operation uuid, p_step text, p_outcome text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE tenant uuid := app.voice_system();
BEGIN
  UPDATE app.voice_provisioning x SET step = p_step, progressed_at = now()
  WHERE x.tenant_id = tenant AND x.id = p_operation AND x.state = 'running';
  IF NOT FOUND THEN RAISE EXCEPTION 'voice: that operation is not being run' USING ERRCODE = '55000'; END IF;
  INSERT INTO app.voice_provisioning_step (tenant_id, operation_id, step, outcome) VALUES (tenant, p_operation, p_step, p_outcome);
END
$$;

-- Ends an attempt and applies what was verified, together. p_seen is what the provider was observed to hold, never what
-- it merely answered: 'present' or 'absent' for a resource, the check's result for a configuration.
CREATE FUNCTION app.voice_finish(p_operation uuid, p_attempt integer, p_state text, p_failure text, p_external text, p_seen text,
  p_delay_seconds integer DEFAULT 0) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE
  tenant uuid := app.voice_system();
  o      app.voice_provisioning;
  r      app.voice_resource;
  final  text := p_state;
  why    text := p_failure;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('voice:' || tenant::text, 0));
  SELECT * INTO o FROM app.voice_provisioning x WHERE x.tenant_id = tenant AND x.id = p_operation FOR UPDATE;
  -- a worker that lost its lease does not report over the one that took it
  IF NOT FOUND OR o.state <> 'running' OR o.attempts <> p_attempt THEN RETURN 'superseded'; END IF;
  IF final = 'requested' AND o.attempts >= 8 THEN final := 'reconciliation_required'; END IF;

  IF o.kind = 'environment' AND final = 'succeeded' AND app.voice_refusal(tenant) IS NOT NULL THEN
    final := 'failed'; why := app.voice_refusal(tenant);
  END IF;
  IF o.kind = 'environment' AND final IN ('succeeded', 'failed') THEN
    UPDATE app.voice_environment e SET state = CASE final WHEN 'succeeded' THEN 'ready' ELSE 'failed' END,
      state_version = e.state_version + 1, changed_at = now() WHERE e.tenant_id = tenant AND e.state = 'provisioning';
  ELSIF o.kind = 'deprovision' AND final = 'succeeded' THEN
    UPDATE app.voice_provider_config c SET state = 'revoked', changed_at = now() WHERE c.tenant_id = tenant AND c.state <> 'revoked';
    UPDATE app.voice_environment e SET state = 'deprovisioned', state_version = e.state_version + 1, changed_at = now()
    WHERE e.tenant_id = tenant AND e.state = 'deprovisioning';
  ELSIF o.kind = 'check_provider' AND final = 'succeeded' THEN
    UPDATE app.voice_provider_config c SET check_status = p_seen, checked_at = now(), version = c.version + 1, changed_at = now(),
      state = CASE WHEN p_seen = 'valid' AND c.state = 'draft' THEN 'valid'
                   WHEN p_seen IN ('authentication_failed', 'expired') AND c.state = 'active' THEN 'suspended'
                   WHEN p_seen <> 'valid' AND c.state = 'valid' THEN 'draft' ELSE c.state END
    WHERE c.tenant_id = tenant AND c.id = o.target AND c.state <> 'revoked';
  ELSIF o.target IS NOT NULL AND o.kind <> 'check_provider' THEN
    SELECT * INTO r FROM app.voice_resource x WHERE x.tenant_id = tenant AND x.id = o.target FOR UPDATE;
    IF p_external IS NOT NULL AND r.state = 'requested' THEN
      UPDATE app.voice_resource x SET external_ref = p_external, state = 'registered', version = x.version + 1, changed_at = now()
      WHERE x.tenant_id = tenant AND x.id = r.id;
      r.state := 'registered';
    END IF;
    IF o.kind IN ('create_resource', 'validate_resource') AND p_seen = 'present' AND r.state IN ('registered', 'unavailable') THEN
      UPDATE app.voice_resource x SET state = 'validated', validated_at = now(), version = x.version + 1, changed_at = now()
      WHERE x.tenant_id = tenant AND x.id = r.id;
    ELSIF o.kind = 'validate_resource' AND p_seen = 'present' THEN
      UPDATE app.voice_resource x SET validated_at = now() WHERE x.tenant_id = tenant AND x.id = r.id;
    ELSIF o.kind IN ('create_resource', 'validate_resource') AND p_seen = 'absent' AND r.state IN ('registered', 'validated', 'active', 'suspended') THEN
      UPDATE app.voice_resource x SET state = 'unavailable', version = x.version + 1, changed_at = now()
      WHERE x.tenant_id = tenant AND x.id = r.id;
    ELSIF o.kind = 'revoke_resource' AND final = 'succeeded' AND r.state <> 'revoked' THEN
      UPDATE app.voice_resource x SET state = 'revoked', version = x.version + 1, changed_at = now()
      WHERE x.tenant_id = tenant AND x.id = r.id;
    END IF;
  END IF;

  UPDATE app.voice_provisioning x SET state = final, state_version = x.state_version + 1, failure = why, lease_until = NULL,
    progressed_at = now(), next_attempt_at = now() + make_interval(secs => greatest(p_delay_seconds, 0)),
    completed_at = CASE WHEN final IN ('succeeded', 'failed') THEN now() END
  WHERE x.tenant_id = tenant AND x.id = o.id;
  RETURN final;
END
$$;

-- expired credentials stop being usable, and active resources are looked at again from time to time
CREATE FUNCTION app.voice_maintain(p_revalidate_hours integer DEFAULT 24) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE changed integer; queued integer;
BEGIN
  UPDATE app.voice_provider_config c SET check_status = 'expired', version = c.version + 1, changed_at = now(),
    state = CASE c.state WHEN 'active' THEN 'suspended' WHEN 'valid' THEN 'draft' ELSE c.state END
  WHERE c.state <> 'revoked' AND c.check_status <> 'expired' AND c.credential_expires_at <= now();
  GET DIAGNOSTICS changed = ROW_COUNT;
  INSERT INTO app.voice_provisioning (tenant_id, kind, target, request_key, fingerprint)
  SELECT r.tenant_id, 'validate_resource', r.id, 'auto:' || r.id || ':' || to_char(now(), 'YYYYMMDDHH24'), 'auto'
  FROM app.voice_resource r WHERE r.state IN ('active', 'suspended')
    AND r.validated_at < now() - make_interval(hours => greatest(p_revalidate_hours, 1))
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS queued = ROW_COUNT;
  RETURN changed + queued;
END
$$;

CREATE FUNCTION app.voice_announce_provisioning(p_limit integer DEFAULT 100)
RETURNS TABLE (subject text, id uuid, version integer, kind text, state text, correlation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
#variable_conflict use_column
DECLARE tenant uuid := app.voice_system();
BEGIN
  RETURN QUERY
    UPDATE app.voice_environment e SET announced = e.state_version
    WHERE e.tenant_id = tenant AND e.announced < e.state_version
    RETURNING 'environment'::text, e.id, e.state_version, 'environment'::text, e.state, e.id;
  RETURN QUERY
    UPDATE app.voice_provisioning o SET announced = o.state_version
    WHERE o.tenant_id = tenant AND o.id IN (SELECT x.id FROM app.voice_provisioning x WHERE x.tenant_id = tenant
          AND x.announced < x.state_version AND x.state IN ('succeeded', 'failed', 'reconciliation_required') LIMIT p_limit FOR UPDATE SKIP LOCKED)
    RETURNING 'operation'::text, o.id, o.state_version, o.kind, o.state, o.correlation_id;
END
$$;

-- ---- operator ------------------------------------------------------------------------------------------------------------
CREATE FUNCTION platform.voice_allocate(p_operator uuid, p_tenant uuid, p_type text, p_provider text, p_region text, p_external text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE made uuid;
BEGIN
  PERFORM events.authenticate_operator(p_operator);
  -- allocated, not yet trusted: the workspace validates and activates it
  INSERT INTO app.voice_resource (tenant_id, type, ownership, provider, region, external_ref, state)
  VALUES (p_tenant, p_type, 'platform_allocated', p_provider, p_region, p_external, 'registered') RETURNING id INTO made;
  RETURN made;
END
$$;

CREATE FUNCTION platform.voice_problems(p_operator uuid)
RETURNS TABLE (tenant_id uuid, operation_id uuid, kind text, state text, failure text, attempts integer, progressed_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
BEGIN
  PERFORM events.authenticate_operator(p_operator);
  RETURN QUERY SELECT o.tenant_id, o.id, o.kind, o.state, o.failure, o.attempts, o.progressed_at FROM app.voice_provisioning o
    WHERE o.state IN ('failed', 'reconciliation_required') OR (o.state IN ('requested', 'running') AND o.progressed_at < now() - interval '30 minutes')
    ORDER BY o.progressed_at DESC LIMIT 200;
END
$$;

REVOKE ALL ON platform.voice_lifecycle FROM PUBLIC;
GRANT SELECT ON platform.voice_lifecycle TO mr_app, mr_platform, mr_maintenance;
REVOKE ALL ON FUNCTION app.voice_refusal(uuid), app.voice_operation_open(uuid, text, text, uuid, text, uuid), app.voice_system(),
  app.voice_admission(text, text), app.voice_provision(text), app.voice_environment_set(integer, text, text),
  app.voice_provider_config_save(text, text, text, timestamptz), app.voice_provider_config_set(uuid, integer, text),
  app.voice_resource_request(text, text, text, uuid, text), app.voice_resource_set(uuid, integer, text),
  app.voice_request(text, text, uuid), app.voice_operation_set(uuid, text), app.voice_claim(integer), app.voice_step(uuid, text, text),
  app.voice_finish(uuid, integer, text, text, text, text, integer), app.voice_maintain(integer),
  app.voice_announce_provisioning(integer), platform.voice_allocate(uuid, uuid, text, text, text, text),
  platform.voice_problems(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.voice_admission(text, text), app.voice_provision(text), app.voice_environment_set(integer, text, text),
  app.voice_provider_config_save(text, text, text, timestamptz), app.voice_provider_config_set(uuid, integer, text),
  app.voice_resource_request(text, text, text, uuid, text), app.voice_resource_set(uuid, integer, text),
  app.voice_request(text, text, uuid), app.voice_operation_set(uuid, text), app.voice_claim(integer), app.voice_step(uuid, text, text),
  app.voice_finish(uuid, integer, text, text, text, text, integer), app.voice_announce_provisioning(integer) TO mr_app;
GRANT EXECUTE ON FUNCTION app.voice_maintain(integer) TO mr_maintenance;
GRANT EXECUTE ON FUNCTION platform.voice_allocate(uuid, uuid, text, text, text, text), platform.voice_problems(uuid) TO mr_platform;

-- seats and connectors are counted as before; voice resources are counted as their own thing
CREATE OR REPLACE FUNCTION commercial.current_count(p_tenant uuid, p_key text) RETURNS bigint LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = pg_catalog AS $$
  SELECT CASE p_key
    WHEN 'seats' THEN (SELECT count(*) FROM app.membership m WHERE m.tenant_id = p_tenant AND m.status IN ('invited', 'active')
                       AND NOT EXISTS (SELECT 1 FROM identity.principal p WHERE p.id = m.principal_id AND p.kind = 'service'))
    WHEN 'voice_resources' THEN (SELECT count(*) FROM app.voice_resource r WHERE r.tenant_id = p_tenant AND r.state IN ('active', 'suspended'))
    ELSE (SELECT count(*) FROM app.integration_installation i WHERE i.tenant_id = p_tenant AND i.state <> 'decommissioned') END
$$;

-- ---- evidence ------------------------------------------------------------------------------------------------------------
INSERT INTO ledger.producer (code, class, authority, ref_columns, execution_column, workflow_column, time_column, fields, hashed) VALUES
  ('voice.environment', 'voice', 'system_record', '{id,state_version}', NULL, NULL, 'changed_at',
    '{id,state,state_version,policy_version}', '{suspension_reason}'),
  ('voice.provider_config', 'voice', 'system_record', '{id,version}', NULL, NULL, 'changed_at',
    '{id,provider,region,state,version,check_status,changed_by}', '{credential_ref}'),
  ('voice.resource', 'voice', 'system_record', '{id,version}', NULL, NULL, 'changed_at',
    '{id,type,ownership,provider,region,state,version}', '{external_ref}'),
  ('voice.provisioning', 'voice', 'system_record', '{id,state_version}', NULL, NULL, 'progressed_at',
    '{id,kind,target,state,state_version,failure,actor,correlation_id}', '{}');
CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE OF state ON app.voice_environment FOR EACH ROW EXECUTE FUNCTION ledger.capture('voice.environment');
CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE OF state, version ON app.voice_provider_config FOR EACH ROW
  EXECUTE FUNCTION ledger.capture('voice.provider_config');
CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE OF version ON app.voice_resource FOR EACH ROW EXECUTE FUNCTION ledger.capture('voice.resource');
CREATE TRIGGER zz_evidence AFTER INSERT OR UPDATE OF state ON app.voice_provisioning FOR EACH ROW
  EXECUTE FUNCTION ledger.capture('voice.provisioning');
UPDATE ledger.producer p SET source = x.tbl::regclass FROM (VALUES
  ('voice.environment', 'app.voice_environment'), ('voice.provider_config', 'app.voice_provider_config'),
  ('voice.resource', 'app.voice_resource'), ('voice.provisioning', 'app.voice_provisioning')) AS x (code, tbl)
WHERE p.code = x.code;

COMMIT;
