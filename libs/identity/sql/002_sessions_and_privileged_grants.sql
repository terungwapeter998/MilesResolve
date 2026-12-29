-- migration: 002_sessions_and_privileged_grants
-- domain: identity and access (BC-02)
-- purpose: persisted sessions with atomic refresh-token rotation and replay revocation; time-bound privileged grants for platform operators that the access decision honours
-- compatibility: contract
-- recovery: forward-only: app.decide now also reads privileged grants; to withdraw operator access revoke the grant rows (revoked_at), do not drop the table. Sessions are revoked by setting revoked_at
-- tenant-impact: high
-- index-lock-ack: every index is created on a table created earlier in this same migration and still empty, so no lock is held on live data
-- security-review: Phase 6 provider-neutral scope approved by the owner 2026-12-20; independent review pending (Gate 18)
-- Phase 6 (docs/engineering/phase-6/03): persists the session rules and privileged-grant rules proven as logic in modules/identity-access.
-- Applied after identity 001 as a superuser by the isolation suites.
-- Design limits: no platform role catalogue, so WHO may approve a grant is not enforced beyond approver <> requester; grant use is attributable
-- through app.security_event (the operator is the actor) but a decision itself is not logged; delegations are not persisted; refresh-token hashes are
-- compared with ordinary equality (they are digests of 256-bit random values, not secrets a timing attack can build up).

SET ROLE mr_owner;

-- ---- sessions: global to a principal, never visible to the runtime role ----------------------------------------------------
CREATE TABLE identity.session (
  id                  uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  principal_id        uuid        NOT NULL REFERENCES identity.principal (id),
  assurance           text        NOT NULL CHECK (assurance IN ('password', 'mfa')),
  issued_at           timestamptz NOT NULL DEFAULT now(),
  last_seen_at        timestamptz NOT NULL DEFAULT now(),
  absolute_expires_at timestamptz NOT NULL,
  idle_seconds        integer     NOT NULL CHECK (idle_seconds BETWEEN 1 AND 1800),
  current_hash        text        NOT NULL CHECK (current_hash ~ '^[0-9a-f]{64}$'),
  previous_hashes     text[]      NOT NULL DEFAULT '{}',
  revoked_at          timestamptz,
  CHECK (absolute_expires_at > issued_at AND absolute_expires_at <= issued_at + interval '12 hours')
);
CREATE UNIQUE INDEX session_current_hash ON identity.session (current_hash);
CREATE INDEX session_principal ON identity.session (principal_id) WHERE revoked_at IS NULL;
ALTER TABLE identity.session ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.session FORCE ROW LEVEL SECURITY;
CREATE POLICY identity_admin ON identity.session TO mr_identity USING (true) WITH CHECK (true);

CREATE FUNCTION identity.session_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'session: rows are never deleted' USING ERRCODE = '55000';
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.principal_id IS DISTINCT FROM OLD.principal_id OR NEW.assurance IS DISTINCT FROM OLD.assurance
     OR NEW.issued_at IS DISTINCT FROM OLD.issued_at OR NEW.absolute_expires_at IS DISTINCT FROM OLD.absolute_expires_at
     OR NEW.idle_seconds IS DISTINCT FROM OLD.idle_seconds THEN
    RAISE EXCEPTION 'session: immutable column' USING ERRCODE = '55000';
  END IF;
  IF OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'session: revoked is final' USING ERRCODE = '55000';
  END IF;
  IF NEW.previous_hashes[1:cardinality(OLD.previous_hashes)] IS DISTINCT FROM OLD.previous_hashes THEN
    RAISE EXCEPTION 'session: used token hashes are kept' USING ERRCODE = '55000';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER session_guard BEFORE UPDATE OR DELETE ON identity.session
  FOR EACH ROW EXECUTE FUNCTION identity.session_guard();

-- Disabling a principal ends every session at once.
CREATE FUNCTION identity.principal_disabled() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF NEW.state = 'disabled' AND OLD.state IS DISTINCT FROM 'disabled' THEN
    UPDATE identity.session SET revoked_at = now() WHERE principal_id = NEW.id AND revoked_at IS NULL;
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER principal_disabled AFTER UPDATE ON identity.principal
  FOR EACH ROW EXECUTE FUNCTION identity.principal_disabled();

-- One atomic step: the row lock serialises concurrent refreshes, so exactly one presenter of a token can rotate it and every later
-- presenter of the same (now old) token is a replay that ends the session. Security invoker: runs with the caller's privileges.
CREATE FUNCTION identity.refresh_session(p_session uuid, p_presented text, p_new text) RETURNS text LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  s identity.session%ROWTYPE;
BEGIN
  IF p_new !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'refresh: new hash must be a sha-256 hex digest' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO s FROM identity.session WHERE id = p_session FOR UPDATE;
  IF NOT FOUND THEN
    RETURN 'unknown';
  END IF;
  IF s.revoked_at IS NOT NULL THEN
    RETURN 'revoked';
  END IF;
  IF (SELECT p.state FROM identity.principal p WHERE p.id = s.principal_id) IS DISTINCT FROM 'active' THEN
    UPDATE identity.session SET revoked_at = now() WHERE id = s.id;
    RETURN 'revoked';
  END IF;
  IF now() >= s.absolute_expires_at OR now() - s.last_seen_at >= make_interval(secs => s.idle_seconds) THEN
    RETURN 'expired';
  END IF;
  IF s.current_hash = p_presented THEN
    UPDATE identity.session SET previous_hashes = previous_hashes || current_hash, current_hash = p_new, last_seen_at = now()
      WHERE id = s.id;
    RETURN 'ok';
  END IF;
  IF p_presented = ANY (s.previous_hashes) THEN
    UPDATE identity.session SET revoked_at = now() WHERE id = s.id;
    RETURN 'replay';
  END IF;
  RETURN 'unknown';
END
$$;

-- ---- privileged grants: platform operator access into one tenant, bounded in time --------------------------------------
CREATE TABLE identity.privileged_grant (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  kind         text        NOT NULL CHECK (kind IN ('standard', 'break_glass')),
  requester    uuid        NOT NULL REFERENCES identity.principal (id),
  approver     uuid        REFERENCES identity.principal (id),
  tenant_id    uuid        NOT NULL REFERENCES platform.tenant (id),
  permissions  text[]      NOT NULL CHECK (cardinality(permissions) BETWEEN 1 AND 6),
  reason       text        NOT NULL CHECK (length(btrim(reason)) >= 20),
  requested_at timestamptz NOT NULL DEFAULT now(),
  starts_at    timestamptz,
  expires_at   timestamptz,
  revoked_at   timestamptz,
  review_due   boolean     NOT NULL DEFAULT false,
  reviewed_at  timestamptz,
  CHECK (approver IS NULL OR approver <> requester),
  CHECK (kind = 'standard' OR approver IS NULL),
  CHECK ((starts_at IS NULL) = (expires_at IS NULL)),
  CHECK (starts_at IS NULL OR kind = 'break_glass' OR approver IS NOT NULL),
  CHECK (expires_at IS NULL OR (expires_at > starts_at
         AND expires_at <= starts_at + CASE kind WHEN 'standard' THEN interval '8 hours' ELSE interval '1 hour' END)),
  CHECK (review_due = (kind = 'break_glass')),
  CHECK (reviewed_at IS NULL OR review_due)
);
CREATE INDEX privileged_grant_lookup ON identity.privileged_grant (requester, tenant_id) WHERE revoked_at IS NULL;
ALTER TABLE identity.privileged_grant ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.privileged_grant FORCE ROW LEVEL SECURITY;
CREATE POLICY identity_admin ON identity.privileged_grant TO mr_identity USING (true) WITH CHECK (true);
-- The runtime role sees only the current principal's own grants for the current tenant (needed by app.decide).
CREATE POLICY own_grants ON identity.privileged_grant FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND requester = app.current_principal());

CREATE FUNCTION identity.privileged_grant_guard() RETURNS trigger LANGUAGE plpgsql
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
CREATE TRIGGER privileged_grant_guard BEFORE INSERT OR UPDATE OR DELETE ON identity.privileged_grant
  FOR EACH ROW EXECUTE FUNCTION identity.privileged_grant_guard();

-- An operator holding a grant is not a member, so the runtime role could not read the operator's own principal row and the decision
-- would treat it as missing. A principal may read itself (and only itself) through this policy; membership visibility is unchanged.
CREATE POLICY self_visible ON identity.principal FOR SELECT TO mr_app USING (id = app.current_principal());

-- ---- the access decision now also honours an active grant -------------------------------------------------------------------
-- A member is decided by roles, as before. A principal with no membership, or whose roles do not carry the permission, is also
-- allowed when it holds a standard grant that was approved, or a break-glass grant, covering this tenant and permission now.
CREATE OR REPLACE FUNCTION app.decide(p_permission text) RETURNS text LANGUAGE plpgsql STABLE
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
  IF me IS NOT NULL AND EXISTS (SELECT 1 FROM app.role_assignment ra JOIN identity.role_permission rp ON rp.role = ra.role
                                WHERE ra.membership_id = me AND ra.state = 'active' AND rp.permission = p_permission) THEN
    RETURN 'ALLOW';
  END IF;
  IF EXISTS (SELECT 1 FROM identity.privileged_grant g
             WHERE g.requester = who AND g.tenant_id = app.current_tenant() AND g.revoked_at IS NULL
               AND g.starts_at <= now() AND now() < g.expires_at
               AND (g.kind = 'break_glass' OR g.approver IS NOT NULL)
               AND p_permission = ANY (g.permissions)) THEN
    RETURN 'ALLOW';
  END IF;
  IF me IS NULL THEN
    RETURN 'INVALID_PRINCIPAL';
  END IF;
  RETURN 'DENY';
END
$$;

RESET ROLE;

-- ---- grants: least privilege -------------------------------------------------------------------------------------------
REVOKE ALL ON identity.session, identity.privileged_grant FROM PUBLIC;
REVOKE ALL ON FUNCTION identity.refresh_session(uuid, text, text) FROM PUBLIC;

GRANT SELECT, INSERT (principal_id, assurance, absolute_expires_at, idle_seconds, current_hash) ON identity.session TO mr_identity;
GRANT UPDATE (last_seen_at, current_hash, previous_hashes, revoked_at) ON identity.session TO mr_identity;
GRANT EXECUTE ON FUNCTION identity.refresh_session(uuid, text, text) TO mr_identity;

GRANT SELECT, INSERT (kind, requester, tenant_id, permissions, reason, expires_at) ON identity.privileged_grant TO mr_identity;
GRANT UPDATE (approver, expires_at, revoked_at, reviewed_at) ON identity.privileged_grant TO mr_identity;
GRANT SELECT (id, kind, requester, approver, tenant_id, permissions, starts_at, expires_at, revoked_at) ON identity.privileged_grant TO mr_app;
