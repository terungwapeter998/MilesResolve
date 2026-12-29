-- migration: 004_integrity_and_concurrency
-- domain: identity and access (BC-02)
-- purpose: authority and target rows are locked while an authorized change is made; no session for a disabled principal; identity history cannot be truncated; a security event names a membership of its own tenant; index for the denial lookup
-- compatibility: contract
-- recovery: forward-only: concurrent administrative changes that conflict are now refused, or one is chosen as a deadlock victim (40P01); callers may run the refused transaction once more. Do not restore the previous trigger functions
-- tenant-impact: high
-- security-review: Phase 7 doc 01 findings D-F01, D-F05, D-F06, D-F07; independent review pending
-- Applied after tenant-context 003, as a superuser. Everything up to COMMIT applies completely or not at all. The index is built
-- concurrently afterwards; if that build fails, drop the invalid index app.security_event_denials and run the last statement again.
-- VALIDATE CONSTRAINT fails, and rolls the migration back, if an existing event names a membership of another tenant: investigate,
-- do not delete events.

BEGIN;

SET ROLE mr_owner;

-- ---- authority is held still while it is used -------------------------------------------------------------------------
-- Without this, two administrators could each pass the check while the other was revoking them, and both changes committed.
-- FOR SHARE makes a concurrent revocation of the actor wait, or makes this statement wait and then read the revoked state.
CREATE FUNCTION app.lock_authority() RETURNS void LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM 1 FROM app.membership m
    WHERE m.tenant_id = app.current_tenant() AND m.principal_id = app.current_principal() FOR SHARE;
  PERFORM 1 FROM app.role_assignment ra JOIN app.membership m ON m.tenant_id = ra.tenant_id AND m.id = ra.membership_id
    WHERE m.tenant_id = app.current_tenant() AND m.principal_id = app.current_principal() FOR SHARE OF ra;
END
$$;
REVOKE ALL ON FUNCTION app.lock_authority() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.lock_authority() TO mr_app;

CREATE OR REPLACE FUNCTION app.membership_authorize() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF current_user <> 'mr_app' THEN
    RETURN NEW;
  END IF;
  PERFORM app.lock_authority();
  IF TG_OP = 'INSERT' THEN
    PERFORM app.require('membership.invite');
  ELSE
    PERFORM app.require('membership.change_status');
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

CREATE OR REPLACE FUNCTION app.role_assignment_authorize() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  me     uuid;
  target text;
BEGIN
  IF current_user <> 'mr_app' THEN
    RETURN NEW;
  END IF;
  PERFORM app.lock_authority();
  IF TG_OP = 'INSERT' THEN
    PERFORM app.require('role.assign');
    me := app.current_member();
    IF NEW.tenant_id IS DISTINCT FROM app.current_tenant() THEN
      RAISE EXCEPTION 'authorization denied: wrong tenant' USING ERRCODE = '42501';
    END IF;
    IF NEW.membership_id = me THEN
      RAISE EXCEPTION 'authorization denied: self assignment' USING ERRCODE = '42501';
    END IF;
    SELECT m.status INTO target FROM app.membership m WHERE m.id = NEW.membership_id FOR SHARE;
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
    PERFORM app.require('role.revoke');
    IF OLD.membership_id = app.current_member() THEN
      RAISE EXCEPTION 'authorization denied: self assignment' USING ERRCODE = '42501';
    END IF;
    -- Ceiling, as for assignment: nobody may revoke a role that carries a permission they lack themselves.
    IF EXISTS (SELECT 1 FROM identity.role_permission rp WHERE rp.role = OLD.role AND NOT EXISTS (
                 SELECT 1 FROM app.role_assignment ma JOIN identity.role_permission mp ON mp.role = ma.role
                 WHERE ma.membership_id = app.current_member() AND ma.state = 'active' AND mp.permission = rp.permission)) THEN
      RAISE EXCEPTION 'authorization denied: role exceeds revoker' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

-- ---- sessions: only for an active principal, also against a concurrent disable -----------------------------------------
CREATE FUNCTION identity.session_requires_active() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM 1 FROM identity.principal p WHERE p.id = NEW.principal_id AND p.state = 'active' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'session: principal is disabled' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER session_requires_active BEFORE INSERT ON identity.session
  FOR EACH ROW EXECUTE FUNCTION identity.session_requires_active();

-- ---- identity history cannot be emptied ---------------------------------------------------------------------------------
CREATE FUNCTION identity.no_truncate() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION '%.%: history is never truncated', TG_TABLE_SCHEMA, TG_TABLE_NAME USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER principal_no_truncate BEFORE TRUNCATE ON identity.principal
  FOR EACH STATEMENT EXECUTE FUNCTION identity.no_truncate();
CREATE TRIGGER external_identity_no_truncate BEFORE TRUNCATE ON identity.external_identity
  FOR EACH STATEMENT EXECUTE FUNCTION identity.no_truncate();
CREATE TRIGGER session_no_truncate BEFORE TRUNCATE ON identity.session
  FOR EACH STATEMENT EXECUTE FUNCTION identity.no_truncate();
CREATE TRIGGER privileged_grant_no_truncate BEFORE TRUNCATE ON identity.privileged_grant
  FOR EACH STATEMENT EXECUTE FUNCTION identity.no_truncate();
CREATE TRIGGER platform_role_no_truncate BEFORE TRUNCATE ON identity.platform_role
  FOR EACH STATEMENT EXECUTE FUNCTION identity.no_truncate();
CREATE TRIGGER role_assignment_no_truncate BEFORE TRUNCATE ON app.role_assignment
  FOR EACH STATEMENT EXECUTE FUNCTION identity.no_truncate();
CREATE TRIGGER delegation_no_truncate BEFORE TRUNCATE ON app.delegation
  FOR EACH STATEMENT EXECUTE FUNCTION identity.no_truncate();

RESET ROLE;

-- ---- an event's subject belongs to the event's tenant -------------------------------------------------------------------
-- Foreign keys MUST be validated by a role that bypasses row security. PostgreSQL assumes a table's owner does, but these tables
-- FORCE row security, so an owner-run validation reads no rows and marks the constraint valid without having checked anything.
DO $$
BEGIN
  IF NOT (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) THEN
    RAISE EXCEPTION 'migration 004 must run as a role that bypasses row security, or validation checks nothing';
  END IF;
  -- membership_principal_fk (identity 001) was added that way, so it has never been checked against rows that already existed.
  IF EXISTS (SELECT 1 FROM app.membership m WHERE NOT EXISTS (SELECT 1 FROM identity.principal p WHERE p.id = m.principal_id)) THEN
    RAISE EXCEPTION 'membership_principal_fk is violated by existing memberships: investigate, do not delete rows';
  END IF;
END
$$;
ALTER TABLE app.security_event ADD CONSTRAINT security_event_subject_fk
  FOREIGN KEY (tenant_id, subject_membership) REFERENCES app.membership (tenant_id, id) NOT VALID;
ALTER TABLE app.security_event VALIDATE CONSTRAINT security_event_subject_fk;

COMMIT;

-- identity_audit.record_denial looks for an identical denial in the last minute; without this it reads every event of the tenant.
CREATE INDEX CONCURRENTLY security_event_denials ON app.security_event (tenant_id, actor_principal, occurred_at)
  WHERE event_type = 'access.denied';
