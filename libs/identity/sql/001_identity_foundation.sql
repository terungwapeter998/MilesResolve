-- migration: 001_identity_foundation
-- domain: identity and access (BC-02)
-- purpose: principals and external identities, role and permission catalogue, authorized membership and role assignment, a deterministic access decision, and an interim security-event record
-- compatibility: contract
-- recovery: forward-only: memberships and role assignments made by the runtime role now need an authorizing principal in the signed token (fail closed). Bootstrap administrators through the owner role; do not restore the previous unauthenticated membership grants
-- tenant-impact: high
-- index-lock-ack: the only index is created on app.role_assignment, a table created earlier in this same migration and still empty, so no lock is held on live data
-- security-review: Phase 6 provider-neutral scope approved by the owner 2026-12-20; independent review pending (Gate 18)
-- Phase 6 (docs/engineering/phase-6/01): closes I-F03 (membership changes unauthorized), I-F04/I-F05 together with the optional `sub` claim of the tenant token.
-- Applied after tenant-context 001 and 002 as a superuser by the isolation suites. Authentication is NOT here: ADR-010 (identity provider) is open.
-- Design limits: no sessions, credentials, MFA, invitation acceptance, delegation, privileged access or service credentials; denied attempts are not recorded
-- (a rolled-back statement cannot keep its own audit row); the initial administrator of a tenant is bootstrapped by the owner role, which is not audited here.

CREATE ROLE mr_identity LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
CREATE ROLE mr_auditor NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;

CREATE SCHEMA identity AUTHORIZATION mr_owner;
REVOKE ALL ON SCHEMA identity FROM PUBLIC;
GRANT USAGE ON SCHEMA identity TO mr_app, mr_identity;

SET ROLE mr_owner;

-- ---- principals: a person or workload, never an address ---------------------------------------------------------------
CREATE TABLE identity.principal (
  id         uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  kind       text        NOT NULL CHECK (kind IN ('human', 'service')),
  state      text        NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE identity.principal ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.principal FORCE ROW LEVEL SECURITY;
CREATE POLICY identity_admin ON identity.principal TO mr_identity USING (true) WITH CHECK (true);
-- A tenant sees only the principals that are members of it (any membership state), and only three columns.
CREATE POLICY members_visible ON identity.principal FOR SELECT TO mr_app
  USING (EXISTS (SELECT 1 FROM app.membership m WHERE m.principal_id = principal.id));

CREATE FUNCTION identity.principal_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'principal: rows are never deleted' USING ERRCODE = '55000';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'principal: immutable column' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER principal_guard BEFORE UPDATE OR DELETE ON identity.principal
  FOR EACH ROW EXECUTE FUNCTION identity.principal_guard();

-- ---- external identities: a provider's subject linked to exactly one principal, permanently --------------------------
CREATE TABLE identity.external_identity (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  principal_id uuid        NOT NULL REFERENCES identity.principal (id),
  provider     text        NOT NULL CHECK (provider ~ '^[a-z0-9][a-z0-9_.-]{0,63}$'),
  subject      text        NOT NULL CHECK (length(subject) BETWEEN 1 AND 255),
  state        text        NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'unlinked')),
  linked_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, subject)
);
ALTER TABLE identity.external_identity ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.external_identity FORCE ROW LEVEL SECURITY;
CREATE POLICY identity_admin ON identity.external_identity TO mr_identity USING (true) WITH CHECK (true);

CREATE FUNCTION identity.external_identity_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'external identity: rows are never deleted' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF (SELECT p.state FROM identity.principal p WHERE p.id = NEW.principal_id) IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'external identity: principal is disabled' USING ERRCODE = '55000';
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.principal_id IS DISTINCT FROM OLD.principal_id OR NEW.provider IS DISTINCT FROM OLD.provider
     OR NEW.subject IS DISTINCT FROM OLD.subject OR NEW.linked_at IS DISTINCT FROM OLD.linked_at THEN
    RAISE EXCEPTION 'external identity: immutable column' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'unlinked' AND NEW.state IS DISTINCT FROM OLD.state THEN
    RAISE EXCEPTION 'external identity: unlinked is final' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER external_identity_guard BEFORE INSERT OR UPDATE OR DELETE ON identity.external_identity
  FOR EACH ROW EXECUTE FUNCTION identity.external_identity_guard();

-- ---- catalogue: explicit permissions, roles as fixed sets, no wildcard -----------------------------------------------------
CREATE TABLE identity.permission (
  code        text PRIMARY KEY CHECK (code ~ '^[a-z_]+[.][a-z_]+$'),
  description text NOT NULL
);
CREATE TABLE identity.role (
  name text PRIMARY KEY CHECK (name ~ '^[a-z_]+$')
);
CREATE TABLE identity.role_permission (
  role       text NOT NULL REFERENCES identity.role (name),
  permission text NOT NULL REFERENCES identity.permission (code),
  PRIMARY KEY (role, permission)
);
INSERT INTO identity.permission (code, description) VALUES
  ('membership.read',          'See the members of the current tenant'),
  ('membership.invite',        'Invite a principal into the current tenant'),
  ('membership.change_status', 'Activate, suspend or revoke a membership other than one''s own'),
  ('role.assign',              'Give a role to another active member, up to the assigner''s own permissions'),
  ('role.revoke',              'Revoke a role assignment other than one''s own'),
  ('security_event.read',      'Read the tenant''s security events');
INSERT INTO identity.role (name) VALUES ('tenant_admin'), ('membership_manager'), ('member');
INSERT INTO identity.role_permission (role, permission) SELECT 'tenant_admin', code FROM identity.permission;
INSERT INTO identity.role_permission (role, permission) VALUES
  ('membership_manager', 'membership.read'), ('membership_manager', 'membership.invite'),
  ('membership_manager', 'membership.change_status'), ('membership_manager', 'role.assign'),
  ('member', 'membership.read');

-- ---- membership: a real principal, and changes need authority --------------------------------------------------------------
ALTER TABLE app.membership ADD CONSTRAINT membership_principal_fk FOREIGN KEY (principal_id) REFERENCES identity.principal (id);

-- ---- tenant-owned role assignment -------------------------------------------------------------------------------------------
CREATE TABLE app.role_assignment (
  tenant_id     uuid        NOT NULL REFERENCES platform.tenant (id),
  id            uuid        NOT NULL DEFAULT gen_random_uuid(),
  membership_id uuid        NOT NULL,
  role          text        NOT NULL REFERENCES identity.role (name),
  state         text        NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'revoked')),
  granted_by    uuid        NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, membership_id) REFERENCES app.membership (tenant_id, id),
  FOREIGN KEY (tenant_id, granted_by) REFERENCES app.membership (tenant_id, id)
);
CREATE UNIQUE INDEX role_assignment_one_active ON app.role_assignment (tenant_id, membership_id, role) WHERE state = 'active';
ALTER TABLE app.role_assignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.role_assignment FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.role_assignment TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());

-- ---- security events (interim; Phase 7 owns the general append-only audit primitive) ------------------------------------
CREATE TABLE app.security_event (
  tenant_id          uuid        NOT NULL REFERENCES platform.tenant (id),
  id                 bigint      GENERATED ALWAYS AS IDENTITY,
  occurred_at        timestamptz NOT NULL DEFAULT now(),
  event_type         text        NOT NULL CHECK (event_type IN ('membership.invited', 'membership.status_changed',
                                                             'role.assigned', 'role.revoked')),
  actor_principal    uuid        NOT NULL,
  subject_membership uuid        NOT NULL,
  detail             text,
  PRIMARY KEY (tenant_id, id)
);
ALTER TABLE app.security_event ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.security_event FORCE ROW LEVEL SECURITY;
CREATE FUNCTION app.security_event_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'security event: append only' USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER security_event_rows BEFORE UPDATE OR DELETE ON app.security_event
  FOR EACH ROW EXECUTE FUNCTION app.security_event_guard();
CREATE TRIGGER security_event_truncate BEFORE TRUNCATE ON app.security_event
  FOR EACH STATEMENT EXECUTE FUNCTION app.security_event_guard();

-- ---- principal and decision functions (security invoker: the caller's own privileges and row security apply) ---------------
-- The principal is read from the same signed token that identifies the tenant, after the token has been verified for an
-- active tenant. No other input (a setting, a header, a parameter) can name a principal.
CREATE FUNCTION app.current_principal() RETURNS uuid LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  tok    text;
  head   text;
  claims jsonb;
  sub    text;
BEGIN
  PERFORM app.current_tenant();
  tok := current_setting('app.tenant_token', true);
  head := split_part(tok, '.', 1);
  claims := convert_from(decode(rpad(translate(head, '-_', '+/'), length(head) + (4 - length(head) % 4) % 4, '='), 'base64'),
                         'UTF8')::jsonb;
  sub := claims ->> 'sub';
  IF sub IS NULL THEN
    RETURN NULL;
  END IF;
  IF sub !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'tenant token rejected: malformed' USING ERRCODE = '28000';
  END IF;
  RETURN sub::uuid;
END
$$;

-- The active membership of the token's principal in the token's tenant, or NULL.
CREATE FUNCTION app.current_member() RETURNS uuid LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$
  SELECT m.id FROM app.membership m
  WHERE m.tenant_id = app.current_tenant() AND m.principal_id = app.current_principal() AND m.status = 'active'
$$;

-- ALLOW, DENY, INVALID_PRINCIPAL or POLICY_UNAVAILABLE. A bad token raises; nothing unknown returns ALLOW.
CREATE FUNCTION app.decide(p_permission text) RETURNS text LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  who    uuid;
  pstate text;
  me     uuid;
BEGIN
  who := app.current_principal();
  IF NOT EXISTS (SELECT 1 FROM identity.permission p WHERE p.code = p_permission) THEN
    RETURN 'POLICY_UNAVAILABLE';
  END IF;
  IF who IS NULL THEN
    RETURN 'INVALID_PRINCIPAL';
  END IF;
  SELECT p.state INTO pstate FROM identity.principal p WHERE p.id = who;
  IF pstate IS DISTINCT FROM 'active' THEN
    RETURN 'INVALID_PRINCIPAL';
  END IF;
  me := app.current_member();
  IF me IS NULL THEN
    RETURN 'INVALID_PRINCIPAL';
  END IF;
  IF EXISTS (SELECT 1 FROM app.role_assignment ra JOIN identity.role_permission rp ON rp.role = ra.role
             WHERE ra.membership_id = me AND ra.state = 'active' AND rp.permission = p_permission) THEN
    RETURN 'ALLOW';
  END IF;
  RETURN 'DENY';
END
$$;

CREATE POLICY readable ON app.security_event FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND app.decide('security_event.read') = 'ALLOW');

-- ---- authorization triggers: only the runtime role is gated; the owner role (migrations, bootstrap) and superusers are not ----
CREATE FUNCTION app.membership_authorize() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF current_user <> 'mr_app' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF app.decide('membership.invite') <> 'ALLOW' THEN
      RAISE EXCEPTION 'authorization denied: membership.invite' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF app.decide('membership.change_status') <> 'ALLOW' THEN
      RAISE EXCEPTION 'authorization denied: membership.change_status' USING ERRCODE = '42501';
    END IF;
    IF OLD.principal_id = app.current_principal() THEN
      RAISE EXCEPTION 'authorization denied: own membership' USING ERRCODE = '42501';
    END IF;
    -- Ceiling: nobody may suspend or revoke a member who holds a permission they lack themselves (a manager cannot lock out an administrator).
    IF EXISTS (SELECT 1 FROM app.role_assignment ra JOIN identity.role_permission rp ON rp.role = ra.role
               WHERE ra.membership_id = OLD.id AND ra.state = 'active' AND NOT EXISTS (
                 SELECT 1 FROM app.role_assignment ma JOIN identity.role_permission mp ON mp.role = ma.role
                 WHERE ma.membership_id = app.current_member() AND ma.state = 'active' AND mp.permission = rp.permission)) THEN
      RAISE EXCEPTION 'authorization denied: target exceeds actor' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER membership_authorize BEFORE INSERT OR UPDATE ON app.membership
  FOR EACH ROW EXECUTE FUNCTION app.membership_authorize();

CREATE FUNCTION app.role_assignment_authorize() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  me     uuid;
  target text;
BEGIN
  IF current_user <> 'mr_app' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF app.decide('role.assign') <> 'ALLOW' THEN
      RAISE EXCEPTION 'authorization denied: role.assign' USING ERRCODE = '42501';
    END IF;
    me := app.current_member();
    IF NEW.tenant_id IS DISTINCT FROM app.current_tenant() THEN
      RAISE EXCEPTION 'authorization denied: wrong tenant' USING ERRCODE = '42501';
    END IF;
    IF NEW.membership_id = me THEN
      RAISE EXCEPTION 'authorization denied: self assignment' USING ERRCODE = '42501';
    END IF;
    SELECT m.status INTO target FROM app.membership m WHERE m.id = NEW.membership_id;
    IF target IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'authorization denied: target membership is not active' USING ERRCODE = '42501';
    END IF;
    IF EXISTS (SELECT 1 FROM identity.role_permission rp WHERE rp.role = NEW.role AND NOT EXISTS (
                 SELECT 1 FROM app.role_assignment ra JOIN identity.role_permission gp ON gp.role = ra.role
                 WHERE ra.membership_id = me AND ra.state = 'active' AND gp.permission = rp.permission)) THEN
      RAISE EXCEPTION 'authorization denied: role exceeds granter' USING ERRCODE = '42501';
    END IF;
    NEW.granted_by := me;
  ELSE
    IF app.decide('role.revoke') <> 'ALLOW' THEN
      RAISE EXCEPTION 'authorization denied: role.revoke' USING ERRCODE = '42501';
    END IF;
    IF OLD.membership_id = app.current_member() THEN
      RAISE EXCEPTION 'authorization denied: self assignment' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER role_assignment_authorize BEFORE INSERT OR UPDATE ON app.role_assignment
  FOR EACH ROW EXECUTE FUNCTION app.role_assignment_authorize();

CREATE FUNCTION app.role_assignment_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'role assignment: rows are never deleted' USING ERRCODE = '55000';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.id IS DISTINCT FROM OLD.id OR NEW.membership_id IS DISTINCT FROM OLD.membership_id
     OR NEW.role IS DISTINCT FROM OLD.role OR NEW.granted_by IS DISTINCT FROM OLD.granted_by
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'role assignment: immutable column' USING ERRCODE = '55000';
  END IF;
  IF OLD.state = 'revoked' THEN
    RAISE EXCEPTION 'role assignment: revoked is final' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER role_assignment_guard BEFORE UPDATE OR DELETE ON app.role_assignment
  FOR EACH ROW EXECUTE FUNCTION app.role_assignment_guard();

-- Events are written in the same transaction as the change, by the recorder only (below), so a change without its event cannot commit.
CREATE FUNCTION app.membership_audit() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF current_user = 'mr_app' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM identity_audit.record('membership.invited', NEW.id, NEW.status);
    ELSE
      PERFORM identity_audit.record('membership.status_changed', NEW.id, OLD.status || '>' || NEW.status);
    END IF;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER membership_audit AFTER INSERT OR UPDATE ON app.membership
  FOR EACH ROW EXECUTE FUNCTION app.membership_audit();

CREATE FUNCTION app.role_assignment_audit() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF current_user = 'mr_app' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM identity_audit.record('role.assigned', NEW.membership_id, NEW.role);
    ELSE
      PERFORM identity_audit.record('role.revoked', NEW.membership_id, NEW.role);
    END IF;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER role_assignment_audit AFTER INSERT OR UPDATE ON app.role_assignment
  FOR EACH ROW EXECUTE FUNCTION app.role_assignment_audit();

RESET ROLE;

-- ---- the recorder: the third and last security definer function; callable only from inside a trigger -----------------------
CREATE SCHEMA identity_audit AUTHORIZATION mr_auditor;
REVOKE ALL ON SCHEMA identity_audit FROM PUBLIC;
GRANT USAGE ON SCHEMA identity_audit TO mr_app;
GRANT USAGE ON SCHEMA app, app_verify TO mr_auditor;
GRANT INSERT ON app.security_event TO mr_auditor;
GRANT EXECUTE ON FUNCTION app.current_tenant(), app.current_principal(), app_verify.verify_active_tenant(text) TO mr_auditor;

CREATE POLICY audit_write ON app.security_event FOR INSERT TO mr_auditor WITH CHECK (tenant_id = app.current_tenant());

SET ROLE mr_auditor;
CREATE FUNCTION identity_audit.record(p_type text, p_subject uuid, p_detail text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  IF pg_trigger_depth() = 0 THEN
    RAISE EXCEPTION 'audit: trigger context only' USING ERRCODE = '42501';
  END IF;
  INSERT INTO app.security_event (tenant_id, event_type, actor_principal, subject_membership, detail)
  VALUES (app.current_tenant(), p_type, app.current_principal(), p_subject, p_detail);
END
$$;
RESET ROLE;
REVOKE ALL ON FUNCTION identity_audit.record(text, uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity_audit.record(text, uuid, text) TO mr_app;

-- ---- grants: least privilege --------------------------------------------------------------------------------------------------
REVOKE ALL ON identity.principal, identity.external_identity, identity.permission, identity.role, identity.role_permission FROM PUBLIC;
REVOKE ALL ON app.role_assignment, app.security_event FROM PUBLIC;
REVOKE ALL ON FUNCTION app.current_principal(), app.current_member(), app.decide(text) FROM PUBLIC;

GRANT SELECT, INSERT (kind) ON identity.principal TO mr_identity;
GRANT UPDATE (state) ON identity.principal TO mr_identity;
GRANT SELECT (id, kind, state) ON identity.principal TO mr_app;

GRANT SELECT, INSERT (principal_id, provider, subject) ON identity.external_identity TO mr_identity;
GRANT UPDATE (state) ON identity.external_identity TO mr_identity;

GRANT SELECT ON identity.permission, identity.role, identity.role_permission TO mr_app, mr_identity;

GRANT SELECT ON app.role_assignment TO mr_app;
GRANT INSERT (tenant_id, membership_id, role) ON app.role_assignment TO mr_app;
GRANT UPDATE (state) ON app.role_assignment TO mr_app;
GRANT SELECT ON app.security_event TO mr_app;

GRANT EXECUTE ON FUNCTION app.current_principal(), app.current_member(), app.decide(text) TO mr_app;
