-- migration: 003_step_up_delegation_and_audit_gaps
-- domain: identity and access (BC-02)
-- purpose: step-up authentication enforced by the access decision; platform roles for operators and grant approvers; persisted agent delegations; audit of denied attempts and of changes made outside the runtime role
-- compatibility: contract
-- recovery: forward-only: app.decide now answers REQUIRE_STEP_UP for sensitive permissions unless the signed token carries mfa, and privileged grants need platform roles. To restore access grant the platform roles and mint tokens from level-2 sessions; do not restore the previous app.decide
-- tenant-impact: high
-- index-lock-ack: every index is created on a table created earlier in this same migration and still empty, so no lock is held on live data
-- security-review: Phase 6 provider-neutral scope approved by the owner 2026-12-20; independent review pending (Gate 18)
-- Phase 6 (docs/engineering/phase-6/05): closes the level-2 policy, who may approve a grant, delegation persistence, denied-attempt audit and the unaudited owner-role changes.
-- Applied after identity 002 as a superuser by the isolation suites.
-- Design limits: a denial is recorded by a fourth security definer function that any signed-in principal can call, so identical denials are recorded at most once a minute;
-- membership invitation acceptance and identity linking are not here (an owner decision on how a person proves they were invited is pending);
-- the log of changes made outside the runtime role names database users, not people, and is only as trustworthy as the database role discipline.

SET ROLE mr_owner;

-- ---- step-up: sensitive permissions need a level-2 session ---------------------------------------------------------------
ALTER TABLE identity.permission ADD COLUMN requires_mfa boolean NOT NULL DEFAULT false;
UPDATE identity.permission SET requires_mfa = true WHERE code IN ('role.assign', 'role.revoke', 'membership.change_status');

CREATE FUNCTION app.current_mfa() RETURNS boolean LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  tok    text;
  head   text;
  claims jsonb;
BEGIN
  PERFORM app.current_tenant();
  tok := current_setting('app.tenant_token', true);
  head := split_part(tok, '.', 1);
  claims := convert_from(decode(rpad(translate(head, '-_', '+/'), length(head) + (4 - length(head) % 4) % 4, '='), 'base64'), 'UTF8')::jsonb;
  RETURN COALESCE((claims -> 'mfa') = 'true'::jsonb, false);
END
$$;

-- ---- platform roles: who may act as an operator and who may approve a grant ------------------------------------------
CREATE TABLE identity.platform_role (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  principal_id uuid        NOT NULL REFERENCES identity.principal (id),
  role         text        NOT NULL CHECK (role IN ('operator', 'grant_approver')),
  granted_at   timestamptz NOT NULL DEFAULT now(),
  revoked_at   timestamptz
);
CREATE UNIQUE INDEX platform_role_one_active ON identity.platform_role (principal_id, role) WHERE revoked_at IS NULL;
ALTER TABLE identity.platform_role ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.platform_role FORCE ROW LEVEL SECURITY;
CREATE POLICY identity_admin ON identity.platform_role TO mr_identity USING (true) WITH CHECK (true);

CREATE FUNCTION identity.platform_role_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'platform role: rows are never deleted' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    IF (SELECT p.kind || ':' || p.state FROM identity.principal p WHERE p.id = NEW.principal_id) IS DISTINCT FROM 'human:active' THEN
      RAISE EXCEPTION 'platform role: only an active human can hold it' USING ERRCODE = '55000';
    END IF;
    NEW.granted_at := now();
    NEW.revoked_at := NULL;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.principal_id IS DISTINCT FROM OLD.principal_id OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.granted_at IS DISTINCT FROM OLD.granted_at THEN
    RAISE EXCEPTION 'platform role: immutable column' USING ERRCODE = '55000';
  END IF;
  IF OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'platform role: revoked is final' USING ERRCODE = '55000';
  END IF;
  NEW.revoked_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER platform_role_guard BEFORE INSERT OR UPDATE OR DELETE ON identity.platform_role
  FOR EACH ROW EXECUTE FUNCTION identity.platform_role_guard();

CREATE OR REPLACE FUNCTION identity.privileged_grant_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  p text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'privileged grant: rows are never deleted' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    FOREACH p IN ARRAY NEW.permissions LOOP
      IF NOT EXISTS (SELECT 1 FROM identity.permission x WHERE x.code = p) THEN
        RAISE EXCEPTION 'privileged grant: unknown permission' USING ERRCODE = '23514';
      END IF;
    END LOOP;
    IF (SELECT count(DISTINCT x) FROM unnest(NEW.permissions) x) <> cardinality(NEW.permissions) THEN
      RAISE EXCEPTION 'privileged grant: duplicate permission' USING ERRCODE = '23514';
    END IF;
    IF (SELECT state FROM identity.principal WHERE id = NEW.requester) IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'privileged grant: requester is disabled' USING ERRCODE = '55000';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM identity.platform_role r WHERE r.principal_id = NEW.requester AND r.role = 'operator' AND r.revoked_at IS NULL) THEN
      RAISE EXCEPTION 'privileged grant: requester is not an operator' USING ERRCODE = '55000';
    END IF;
    NEW.requested_at := now();
    NEW.revoked_at := NULL;
    NEW.reviewed_at := NULL;
    NEW.review_due := (NEW.kind = 'break_glass');
    IF NEW.kind = 'standard' THEN
      NEW.approver := NULL;
      NEW.starts_at := NULL;
      NEW.expires_at := NULL;
    ELSE
      NEW.starts_at := now(); -- break-glass is active at once, never later and never backdated
    END IF;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.kind IS DISTINCT FROM OLD.kind OR NEW.requester IS DISTINCT FROM OLD.requester
     OR NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.permissions IS DISTINCT FROM OLD.permissions
     OR NEW.reason IS DISTINCT FROM OLD.reason OR NEW.requested_at IS DISTINCT FROM OLD.requested_at
     OR NEW.review_due IS DISTINCT FROM OLD.review_due THEN
    RAISE EXCEPTION 'privileged grant: immutable column' USING ERRCODE = '55000';
  END IF;
  IF NEW.approver IS DISTINCT FROM OLD.approver OR NEW.starts_at IS DISTINCT FROM OLD.starts_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    IF OLD.approver IS NOT NULL OR OLD.starts_at IS NOT NULL OR OLD.kind <> 'standard' OR OLD.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'privileged grant: approval is final' USING ERRCODE = '55000';
    END IF;
    IF (SELECT state FROM identity.principal WHERE id = NEW.approver) IS DISTINCT FROM 'active' THEN
      RAISE EXCEPTION 'privileged grant: approver is disabled' USING ERRCODE = '55000';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM identity.platform_role r WHERE r.principal_id = NEW.approver AND r.role = 'grant_approver' AND r.revoked_at IS NULL) THEN
      RAISE EXCEPTION 'privileged grant: approver does not hold the grant_approver role' USING ERRCODE = '55000';
    END IF;
    NEW.starts_at := now();
  END IF;
  IF OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    RAISE EXCEPTION 'privileged grant: revoked is final' USING ERRCODE = '55000';
  END IF;
  IF NEW.revoked_at IS DISTINCT FROM OLD.revoked_at THEN
    NEW.revoked_at := now();
  END IF;
  IF OLD.reviewed_at IS NOT NULL AND NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at THEN
    RAISE EXCEPTION 'privileged grant: review is final' USING ERRCODE = '55000';
  END IF;
  IF NEW.reviewed_at IS DISTINCT FROM OLD.reviewed_at THEN
    NEW.reviewed_at := now();
  END IF;
  RETURN NEW;
END
$$;

-- ---- one place that turns a decision into a refusal --------------------------------------------------------------------------
CREATE FUNCTION app.require(p_permission text) RETURNS void LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  d text;
BEGIN
  d := app.decide(p_permission);
  IF d = 'ALLOW' THEN
    RETURN;
  ELSIF d = 'REQUIRE_STEP_UP' THEN
    RAISE EXCEPTION 'step-up required: %', p_permission USING ERRCODE = '42501';
  END IF;
  RAISE EXCEPTION 'authorization denied: %', p_permission USING ERRCODE = '42501';
END
$$;

CREATE OR REPLACE FUNCTION app.membership_authorize() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF current_user <> 'mr_app' THEN
    RETURN NEW;
  END IF;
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
  IF TG_OP = 'INSERT' THEN
    PERFORM app.require('role.assign');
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

-- ---- delegations: an agent acts inside what its initiator holds now ---------------------------------------------------
-- The agent is a service principal that is an active member of the tenant (with no roles of its own), so ordinary member visibility applies.
CREATE TABLE app.delegation (
  tenant_id            uuid        NOT NULL REFERENCES platform.tenant (id),
  id                   uuid        NOT NULL DEFAULT gen_random_uuid(),
  initiator_membership uuid        NOT NULL,
  agent_membership     uuid        NOT NULL,
  permissions          text[]      NOT NULL CHECK (cardinality(permissions) BETWEEN 1 AND 6),
  created_at           timestamptz NOT NULL DEFAULT now(),
  expires_at           timestamptz NOT NULL,
  revoked_at           timestamptz,
  PRIMARY KEY (tenant_id, id),
  FOREIGN KEY (tenant_id, initiator_membership) REFERENCES app.membership (tenant_id, id),
  FOREIGN KEY (tenant_id, agent_membership) REFERENCES app.membership (tenant_id, id),
  CHECK (initiator_membership <> agent_membership),
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '1 hour')
);
CREATE INDEX delegation_agent ON app.delegation (tenant_id, agent_membership) WHERE revoked_at IS NULL;
ALTER TABLE app.delegation ENABLE ROW LEVEL SECURITY;
ALTER TABLE app.delegation FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON app.delegation TO mr_app
  USING (tenant_id = app.current_tenant()) WITH CHECK (tenant_id = app.current_tenant());

CREATE FUNCTION app.delegation_authorize() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  me uuid;
  p  text;
BEGIN
  IF current_user <> 'mr_app' THEN
    RETURN NEW;
  END IF;
  me := app.current_member();
  IF TG_OP = 'INSERT' THEN
    IF me IS NULL OR NEW.initiator_membership IS DISTINCT FROM me THEN
      RAISE EXCEPTION 'authorization denied: a delegation must come from the caller' USING ERRCODE = '42501';
    END IF;
    IF NEW.tenant_id IS DISTINCT FROM app.current_tenant() THEN
      RAISE EXCEPTION 'authorization denied: wrong tenant' USING ERRCODE = '42501';
    END IF;
    IF (SELECT p2.kind || ':' || m.status FROM app.membership m JOIN identity.principal p2 ON p2.id = m.principal_id
        WHERE m.id = NEW.agent_membership) IS DISTINCT FROM 'service:active' THEN
      RAISE EXCEPTION 'authorization denied: the agent must be an active service member of the tenant' USING ERRCODE = '42501';
    END IF;
    FOREACH p IN ARRAY NEW.permissions LOOP
      IF NOT EXISTS (SELECT 1 FROM identity.permission x WHERE x.code = p AND NOT x.requires_mfa) THEN
        RAISE EXCEPTION 'authorization denied: permission cannot be delegated' USING ERRCODE = '42501';
      END IF;
      IF NOT EXISTS (SELECT 1 FROM app.role_assignment ra JOIN identity.role_permission rp ON rp.role = ra.role
                     WHERE ra.membership_id = me AND ra.state = 'active' AND rp.permission = p) THEN
        RAISE EXCEPTION 'authorization denied: delegation exceeds the initiator' USING ERRCODE = '42501';
      END IF;
    END LOOP;
    IF (SELECT count(DISTINCT x) FROM unnest(NEW.permissions) x) <> cardinality(NEW.permissions) THEN
      RAISE EXCEPTION 'authorization denied: duplicate permission' USING ERRCODE = '42501';
    END IF;
  ELSE
    IF OLD.initiator_membership IS DISTINCT FROM me THEN
      PERFORM app.require('role.revoke');
    END IF;
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER delegation_authorize BEFORE INSERT OR UPDATE ON app.delegation
  FOR EACH ROW EXECUTE FUNCTION app.delegation_authorize();

CREATE FUNCTION app.delegation_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'delegation: rows are never deleted' USING ERRCODE = '55000';
  END IF;
  IF NEW.tenant_id IS DISTINCT FROM OLD.tenant_id OR NEW.id IS DISTINCT FROM OLD.id
     OR NEW.initiator_membership IS DISTINCT FROM OLD.initiator_membership OR NEW.agent_membership IS DISTINCT FROM OLD.agent_membership
     OR NEW.permissions IS DISTINCT FROM OLD.permissions OR NEW.created_at IS DISTINCT FROM OLD.created_at
     OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'delegation: immutable column' USING ERRCODE = '55000';
  END IF;
  IF OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'delegation: revoked is final' USING ERRCODE = '55000';
  END IF;
  NEW.revoked_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER delegation_guard BEFORE UPDATE OR DELETE ON app.delegation
  FOR EACH ROW EXECUTE FUNCTION app.delegation_guard();

-- ---- the access decision: roles, grants, delegations; step-up for sensitive permissions ---------------------------------------
CREATE OR REPLACE FUNCTION app.decide(p_permission text) RETURNS text LANGUAGE plpgsql STABLE
SET search_path = pg_catalog
AS $$
DECLARE
  who       uuid;
  pkind     text;
  pstate    text;
  me        uuid;
  needs_mfa boolean;
BEGIN
  who := app.current_principal();
  SELECT x.requires_mfa INTO needs_mfa FROM identity.permission x WHERE x.code = p_permission;
  IF NOT FOUND THEN
    RETURN 'POLICY_UNAVAILABLE';
  END IF;
  IF who IS NULL THEN
    RETURN 'INVALID_PRINCIPAL';
  END IF;
  SELECT p.kind, p.state INTO pkind, pstate FROM identity.principal p WHERE p.id = who;
  IF pstate IS DISTINCT FROM 'active' THEN
    RETURN 'INVALID_PRINCIPAL';
  END IF;
  me := app.current_member();
  IF me IS NOT NULL AND EXISTS (SELECT 1 FROM app.role_assignment ra JOIN identity.role_permission rp ON rp.role = ra.role
                                WHERE ra.membership_id = me AND ra.state = 'active' AND rp.permission = p_permission) THEN
    IF needs_mfa AND NOT app.current_mfa() THEN
      RETURN 'REQUIRE_STEP_UP';
    END IF;
    RETURN 'ALLOW';
  END IF;
  IF EXISTS (SELECT 1 FROM identity.privileged_grant g
             WHERE g.requester = who AND g.tenant_id = app.current_tenant() AND g.revoked_at IS NULL
               AND g.starts_at <= now() AND now() < g.expires_at
               AND (g.kind = 'break_glass' OR g.approver IS NOT NULL)
               AND p_permission = ANY (g.permissions)
               AND EXISTS (SELECT 1 FROM identity.platform_role r WHERE r.principal_id = g.requester AND r.role = 'operator' AND r.revoked_at IS NULL)) THEN
    IF NOT app.current_mfa() THEN
      RETURN 'REQUIRE_STEP_UP'; -- operator access always needs a level-2 session
    END IF;
    RETURN 'ALLOW';
  END IF;
  IF pkind = 'service' AND me IS NOT NULL AND NOT needs_mfa AND EXISTS (
       SELECT 1 FROM app.delegation d
       JOIN app.membership im ON im.tenant_id = d.tenant_id AND im.id = d.initiator_membership AND im.status = 'active'
       JOIN identity.principal ip ON ip.id = im.principal_id AND ip.state = 'active'
       WHERE d.agent_membership = me AND d.tenant_id = app.current_tenant() AND d.revoked_at IS NULL AND now() < d.expires_at
         AND p_permission = ANY (d.permissions)
         AND EXISTS (SELECT 1 FROM app.role_assignment ra JOIN identity.role_permission rp ON rp.role = ra.role
                     WHERE ra.membership_id = im.id AND ra.state = 'active' AND rp.permission = p_permission)) THEN
    RETURN 'ALLOW'; -- only while the initiator still holds the permission
  END IF;
  IF me IS NULL THEN
    RETURN 'INVALID_PRINCIPAL';
  END IF;
  RETURN 'DENY';
END
$$;

-- ---- audit events: more kinds, an optional subject, and who an agent acted for ----------------------------------------------
ALTER TABLE app.security_event DROP CONSTRAINT security_event_event_type_check;
ALTER TABLE app.security_event ADD CONSTRAINT security_event_event_type_check CHECK (event_type IN
  ('membership.invited', 'membership.status_changed', 'role.assigned', 'role.revoked', 'delegation.created', 'delegation.revoked', 'access.denied'));
ALTER TABLE app.security_event ALTER COLUMN subject_membership DROP NOT NULL;
ALTER TABLE app.security_event ADD COLUMN on_behalf_of uuid[];

CREATE FUNCTION app.delegation_audit() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF current_user = 'mr_app' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM identity_audit.record('delegation.created', NEW.agent_membership, array_to_string(NEW.permissions, ','));
    ELSE
      PERFORM identity_audit.record('delegation.revoked', NEW.agent_membership, array_to_string(NEW.permissions, ','));
    END IF;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER delegation_audit AFTER INSERT OR UPDATE ON app.delegation
  FOR EACH ROW EXECUTE FUNCTION app.delegation_audit();

-- ---- changes made outside the runtime role leave a trace (owner-role bootstrap, repairs) -------------------------------------
CREATE TABLE identity.admin_change (
  id        bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at        timestamptz NOT NULL DEFAULT now(),
  db_user   text        NOT NULL,
  session_user_name text NOT NULL,
  table_name text       NOT NULL CHECK (table_name IN ('app.membership', 'app.role_assignment', 'app.delegation')),
  operation text        NOT NULL,
  tenant_id uuid        NOT NULL,
  row_id    uuid        NOT NULL,
  detail    text
);
CREATE FUNCTION identity.admin_change_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'admin change log: append only' USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER admin_change_rows BEFORE UPDATE OR DELETE ON identity.admin_change FOR EACH ROW EXECUTE FUNCTION identity.admin_change_guard();
CREATE TRIGGER admin_change_truncate BEFORE TRUNCATE ON identity.admin_change FOR EACH STATEMENT EXECUTE FUNCTION identity.admin_change_guard();

CREATE FUNCTION app.admin_change_audit() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF current_user <> 'mr_app' THEN
    INSERT INTO identity.admin_change (db_user, session_user_name, table_name, operation, tenant_id, row_id, detail)
    VALUES (current_user, session_user, TG_TABLE_SCHEMA || '.' || TG_TABLE_NAME, TG_OP, NEW.tenant_id, NEW.id,
            CASE TG_TABLE_NAME WHEN 'membership' THEN to_jsonb(NEW) ->> 'status'
                               WHEN 'role_assignment' THEN (to_jsonb(NEW) ->> 'role') || ':' || (to_jsonb(NEW) ->> 'state') ELSE NULL END);
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER admin_change_membership AFTER INSERT OR UPDATE ON app.membership FOR EACH ROW EXECUTE FUNCTION app.admin_change_audit();
CREATE TRIGGER admin_change_role_assignment AFTER INSERT OR UPDATE ON app.role_assignment FOR EACH ROW EXECUTE FUNCTION app.admin_change_audit();
CREATE TRIGGER admin_change_delegation AFTER INSERT OR UPDATE ON app.delegation FOR EACH ROW EXECUTE FUNCTION app.admin_change_audit();

RESET ROLE;

-- ---- the recorder learns who an agent acted for; a fourth definer records denials -------------------------------------------
GRANT SELECT ON app.delegation TO mr_auditor;
GRANT SELECT (tenant_id, id, principal_id, status) ON app.membership TO mr_auditor;
GRANT SELECT (tenant_id, event_type, actor_principal, detail, occurred_at) ON app.security_event TO mr_auditor;
GRANT EXECUTE ON FUNCTION app.current_member() TO mr_auditor;
CREATE POLICY audit_read ON app.delegation FOR SELECT TO mr_auditor USING (tenant_id = app.current_tenant());
CREATE POLICY audit_read ON app.membership FOR SELECT TO mr_auditor USING (tenant_id = app.current_tenant());
CREATE POLICY audit_read ON app.security_event FOR SELECT TO mr_auditor USING (tenant_id = app.current_tenant());

SET ROLE mr_auditor;
CREATE OR REPLACE FUNCTION identity_audit.record(p_type text, p_subject uuid, p_detail text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  who      uuid;
  perm     text;
  delegate uuid[];
BEGIN
  IF pg_trigger_depth() = 0 THEN
    RAISE EXCEPTION 'audit: trigger context only' USING ERRCODE = '42501';
  END IF;
  who := app.current_principal();
  perm := CASE p_type WHEN 'membership.invited' THEN 'membership.invite' WHEN 'membership.status_changed' THEN 'membership.change_status'
                      WHEN 'role.assigned' THEN 'role.assign' WHEN 'role.revoked' THEN 'role.revoke' ELSE NULL END;
  IF perm IS NOT NULL THEN
    SELECT array_agg(DISTINCT im.principal_id) INTO delegate
    FROM app.delegation d
    JOIN app.membership am ON am.tenant_id = d.tenant_id AND am.id = d.agent_membership AND am.principal_id = who
    JOIN app.membership im ON im.tenant_id = d.tenant_id AND im.id = d.initiator_membership
    WHERE d.tenant_id = app.current_tenant() AND d.revoked_at IS NULL AND now() < d.expires_at AND perm = ANY (d.permissions);
  END IF;
  INSERT INTO app.security_event (tenant_id, event_type, actor_principal, subject_membership, detail, on_behalf_of)
  VALUES (app.current_tenant(), p_type, who, p_subject, p_detail, delegate);
END
$$;

-- Denials cannot be recorded by the failed statement itself (it rolls back), so the caller records them afterwards. The caller can only
-- describe itself, in its own tenant, with a permission that exists, and an identical denial is recorded at most once a minute.
CREATE FUNCTION identity_audit.record_denial(p_permission text, p_outcome text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  who    uuid;
  shown  text;
BEGIN
  IF p_outcome NOT IN ('DENY', 'INVALID_PRINCIPAL', 'REQUIRE_STEP_UP') OR p_permission !~ '^[a-z_]+[.][a-z_]+$' THEN
    RETURN;
  END IF;
  who := app.current_principal();
  IF who IS NULL THEN
    RETURN;
  END IF;
  shown := p_permission || ':' || p_outcome;
  IF EXISTS (SELECT 1 FROM app.security_event e WHERE e.tenant_id = app.current_tenant() AND e.event_type = 'access.denied'
             AND e.actor_principal = who AND e.detail = shown AND e.occurred_at > now() - interval '1 minute') THEN
    RETURN;
  END IF;
  INSERT INTO app.security_event (tenant_id, event_type, actor_principal, subject_membership, detail)
  VALUES (app.current_tenant(), 'access.denied', who, NULL, shown);
END
$$;
RESET ROLE;
REVOKE ALL ON FUNCTION identity_audit.record_denial(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION identity_audit.record_denial(text, text) TO mr_app;

-- ---- grants: least privilege --------------------------------------------------------------------------------------------------
REVOKE ALL ON identity.platform_role, identity.admin_change FROM PUBLIC;
REVOKE ALL ON app.delegation FROM PUBLIC;
REVOKE ALL ON FUNCTION app.current_mfa(), app.require(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.current_mfa(), app.require(text) TO mr_app;
GRANT EXECUTE ON FUNCTION app.current_mfa() TO mr_auditor;

-- The runtime role may see only the caller's own platform roles (the decision checks the operator role is still held).
CREATE POLICY own_roles ON identity.platform_role FOR SELECT TO mr_app USING (principal_id = app.current_principal());
GRANT SELECT (principal_id, role, revoked_at) ON identity.platform_role TO mr_app;
GRANT SELECT, INSERT (principal_id, role) ON identity.platform_role TO mr_identity;
GRANT UPDATE (revoked_at) ON identity.platform_role TO mr_identity;

GRANT SELECT ON app.delegation TO mr_app;
GRANT INSERT (tenant_id, initiator_membership, agent_membership, permissions, expires_at) ON app.delegation TO mr_app;
GRANT UPDATE (revoked_at) ON app.delegation TO mr_app;
