-- migration: 006_audit_credentials_revocation
-- domain: identity and access (BC-02)
-- purpose: a platform-level identity event log (sign-in, sessions, grants, platform roles, principals, service credentials); service credentials; a revocation waits for, or stops, a change in flight; the access decision refuses repeatable read; a bound on rotations of one session
-- compatibility: contract
-- recovery: forward-only: app.require now takes advisory locks and app.decide refuses REPEATABLE READ (use read committed). Service credentials are withdrawn by setting revoked_at; do not drop the log
-- tenant-impact: high
-- index-lock-ack: every index is created on a table created earlier in this same migration and still empty, so no lock is held on live data
-- security-review: Phase 6 follow-up (R13, P6-R06, R9); no security definer function is added; independent review pending
-- Applied after identity 005, as a superuser. Runs in one transaction: it applies completely or not at all.

BEGIN;

SET ROLE mr_owner;

-- ---- identity events: what happens to identities, outside any one tenant -----------------------------------------------
-- No token, secret, reason text or address is ever written here. Rows are never changed; how long they are kept is an
-- owner decision that has not been made.
CREATE TABLE identity.security_log (
  id           bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  event_type   text        NOT NULL CHECK (event_type IN (
                 'signin.failed', 'session.opened', 'session.refreshed', 'session.logout', 'session.replay', 'session.ended',
                 'session.refresh_refused', 'grant.requested', 'grant.break_glass', 'grant.approved', 'grant.revoked',
                 'grant.reviewed', 'platform_role.granted', 'platform_role.revoked', 'principal.disabled',
                 'credential.issued', 'credential.revoked', 'service.refused')),
  principal_id uuid,   -- whom it is about
  actor        uuid,   -- who did it, when a person is known
  tenant_id    uuid,   -- set only when the event concerns one tenant, which may then read it
  ref_id       uuid,   -- the session, grant, role or credential
  detail       text        CHECK (length(detail) <= 300)
);
CREATE INDEX security_log_tenant ON identity.security_log (tenant_id, id) WHERE tenant_id IS NOT NULL;
CREATE INDEX security_log_recent ON identity.security_log (event_type, occurred_at);
ALTER TABLE identity.security_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.security_log FORCE ROW LEVEL SECURITY;
CREATE POLICY identity_admin ON identity.security_log TO mr_identity USING (true) WITH CHECK (true);
CREATE POLICY tenant_readable ON identity.security_log FOR SELECT TO mr_app
  USING (tenant_id = app.current_tenant() AND app.decide('security_event.read') = 'ALLOW');

CREATE FUNCTION identity.security_log_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'identity log: append only' USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER security_log_rows BEFORE UPDATE OR DELETE ON identity.security_log
  FOR EACH ROW EXECUTE FUNCTION identity.security_log_guard();
CREATE TRIGGER security_log_truncate BEFORE TRUNCATE ON identity.security_log
  FOR EACH STATEMENT EXECUTE FUNCTION identity.security_log_guard();

-- The person acting, when the tool that makes the change says so. It is attribution, not proof: whoever holds the identity
-- role can write it.
CREATE FUNCTION identity.acting() RETURNS uuid LANGUAGE sql STABLE
SET search_path = pg_catalog
AS $$ SELECT nullif(current_setting('mr.actor', true), '')::uuid $$;

CREATE FUNCTION identity.session_log() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  why text;
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO identity.security_log (event_type, principal_id, ref_id, detail)
    VALUES ('session.opened', NEW.principal_id, NEW.id, NEW.assurance);
  ELSIF NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL THEN
    why := coalesce(nullif(current_setting('mr.session_end', true), ''), 'revoked');
    INSERT INTO identity.security_log (event_type, principal_id, actor, ref_id, detail)
    VALUES (CASE why WHEN 'replay' THEN 'session.replay' WHEN 'logout' THEN 'session.logout' ELSE 'session.ended' END,
            NEW.principal_id, identity.acting(), NEW.id, why);
  ELSIF NEW.current_hash IS DISTINCT FROM OLD.current_hash THEN
    INSERT INTO identity.security_log (event_type, principal_id, ref_id) VALUES ('session.refreshed', NEW.principal_id, NEW.id);
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER session_log AFTER INSERT OR UPDATE ON identity.session
  FOR EACH ROW EXECUTE FUNCTION identity.session_log();

CREATE FUNCTION identity.privileged_grant_log() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  what text := NEW.kind || ':' || array_to_string(NEW.permissions, ',');
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO identity.security_log (event_type, principal_id, actor, tenant_id, ref_id, detail)
    VALUES (CASE NEW.kind WHEN 'break_glass' THEN 'grant.break_glass' ELSE 'grant.requested' END,
            NEW.requester, coalesce(identity.acting(), NEW.requester), NEW.tenant_id, NEW.id, what);
    RETURN NULL;
  END IF;
  IF NEW.approver IS NOT NULL AND OLD.approver IS NULL THEN
    INSERT INTO identity.security_log (event_type, principal_id, actor, tenant_id, ref_id, detail)
    VALUES ('grant.approved', NEW.requester, NEW.approver, NEW.tenant_id, NEW.id, what);
  END IF;
  IF NEW.revoked_at IS NOT NULL AND OLD.revoked_at IS NULL THEN
    INSERT INTO identity.security_log (event_type, principal_id, actor, tenant_id, ref_id, detail)
    VALUES ('grant.revoked', NEW.requester, identity.acting(), NEW.tenant_id, NEW.id, what);
  END IF;
  IF NEW.reviewed_at IS NOT NULL AND OLD.reviewed_at IS NULL THEN
    INSERT INTO identity.security_log (event_type, principal_id, actor, tenant_id, ref_id, detail)
    VALUES ('grant.reviewed', NEW.requester, identity.acting(), NEW.tenant_id, NEW.id, what);
  END IF;
  RETURN NULL;
END
$$;
CREATE TRIGGER privileged_grant_log AFTER INSERT OR UPDATE ON identity.privileged_grant
  FOR EACH ROW EXECUTE FUNCTION identity.privileged_grant_log();

CREATE FUNCTION identity.platform_role_log() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO identity.security_log (event_type, principal_id, actor, ref_id, detail)
  VALUES (CASE TG_OP WHEN 'INSERT' THEN 'platform_role.granted' ELSE 'platform_role.revoked' END,
          NEW.principal_id, identity.acting(), NEW.id, NEW.role);
  RETURN NULL;
END
$$;
CREATE TRIGGER platform_role_log AFTER INSERT OR UPDATE ON identity.platform_role
  FOR EACH ROW EXECUTE FUNCTION identity.platform_role_log();

CREATE FUNCTION identity.principal_log() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO identity.security_log (event_type, principal_id, actor) VALUES ('principal.disabled', NEW.id, identity.acting());
  RETURN NULL;
END
$$;
CREATE TRIGGER principal_log AFTER UPDATE OF state ON identity.principal
  FOR EACH ROW WHEN (OLD.state = 'active' AND NEW.state = 'disabled') EXECUTE FUNCTION identity.principal_log();

-- ---- sessions: rotation as before, with its events and a bound ---------------------------------------------------------
-- Used digests are all kept, so that any replay is recognised; instead of forgetting old ones, a session that has been
-- rotated 1000 times is ended and the person signs in again.
ALTER TABLE identity.session ADD CONSTRAINT session_rotations_bounded CHECK (cardinality(previous_hashes) <= 1000) NOT VALID;

CREATE OR REPLACE FUNCTION identity.refresh_session(p_session uuid, p_presented text, p_new text) RETURNS text LANGUAGE plpgsql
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
    INSERT INTO identity.security_log (event_type, principal_id, ref_id, detail)
    VALUES ('session.refresh_refused', s.principal_id, s.id, 'revoked');
    RETURN 'revoked';
  END IF;
  IF (SELECT p.state FROM identity.principal p WHERE p.id = s.principal_id) IS DISTINCT FROM 'active' THEN
    PERFORM set_config('mr.session_end', 'principal_disabled', true);
    UPDATE identity.session SET revoked_at = now() WHERE id = s.id;
    RETURN 'revoked';
  END IF;
  IF now() >= s.absolute_expires_at OR now() - s.last_seen_at >= make_interval(secs => s.idle_seconds) THEN
    INSERT INTO identity.security_log (event_type, principal_id, ref_id, detail)
    VALUES ('session.refresh_refused', s.principal_id, s.id, 'expired');
    RETURN 'expired';
  END IF;
  IF s.current_hash = p_presented THEN
    IF cardinality(s.previous_hashes) >= 1000 THEN
      PERFORM set_config('mr.session_end', 'rotation_limit', true);
      UPDATE identity.session SET revoked_at = now() WHERE id = s.id;
      RETURN 'revoked';
    END IF;
    UPDATE identity.session SET previous_hashes = previous_hashes || current_hash, current_hash = p_new, last_seen_at = now()
      WHERE id = s.id;
    RETURN 'ok';
  END IF;
  IF p_presented = ANY (s.previous_hashes) THEN
    PERFORM set_config('mr.session_end', 'replay', true);
    UPDATE identity.session SET revoked_at = now() WHERE id = s.id;
    RETURN 'replay';
  END IF;
  RETURN 'unknown';
END
$$;

-- ---- service credentials: how a workload proves it is a service principal ----------------------------------------------
-- Only the SHA-256 digest of a 256-bit random secret is stored. Rotation is: issue a second one, move the workload, revoke
-- the first. Every credential has an end, chosen by whoever issues it.
CREATE TABLE identity.service_credential (
  id           uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  principal_id uuid        NOT NULL REFERENCES identity.principal (id),
  secret_hash  text        NOT NULL UNIQUE CHECK (secret_hash ~ '^[0-9a-f]{64}$'),
  label        text        NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 100),
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  revoked_at   timestamptz,
  CHECK (expires_at > created_at)
);
CREATE INDEX service_credential_principal ON identity.service_credential (principal_id) WHERE revoked_at IS NULL;
ALTER TABLE identity.service_credential ENABLE ROW LEVEL SECURITY;
ALTER TABLE identity.service_credential FORCE ROW LEVEL SECURITY;
CREATE POLICY identity_admin ON identity.service_credential TO mr_identity USING (true) WITH CHECK (true);

CREATE FUNCTION identity.service_credential_guard() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'service credential: rows are never deleted' USING ERRCODE = '55000';
  END IF;
  IF TG_OP = 'INSERT' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended('mr.service_credential:' || NEW.principal_id::text, 0));
    PERFORM 1 FROM identity.principal p WHERE p.id = NEW.principal_id AND p.kind = 'service' AND p.state = 'active' FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'service credential: only an active service principal can hold one' USING ERRCODE = '55000';
    END IF;
    IF (SELECT count(*) FROM identity.service_credential c
        WHERE c.principal_id = NEW.principal_id AND c.revoked_at IS NULL AND c.expires_at > now()) >= 2 THEN
      RAISE EXCEPTION 'service credential: two are live already; revoke one first' USING ERRCODE = '55000';
    END IF;
    NEW.created_at := now();
    NEW.revoked_at := NULL;
    RETURN NEW;
  END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.principal_id IS DISTINCT FROM OLD.principal_id OR NEW.secret_hash IS DISTINCT FROM OLD.secret_hash
     OR NEW.label IS DISTINCT FROM OLD.label OR NEW.created_at IS DISTINCT FROM OLD.created_at OR NEW.expires_at IS DISTINCT FROM OLD.expires_at THEN
    RAISE EXCEPTION 'service credential: immutable column' USING ERRCODE = '55000';
  END IF;
  IF OLD.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'service credential: revoked is final' USING ERRCODE = '55000';
  END IF;
  NEW.revoked_at := now();
  RETURN NEW;
END
$$;
CREATE TRIGGER service_credential_guard BEFORE INSERT OR UPDATE OR DELETE ON identity.service_credential
  FOR EACH ROW EXECUTE FUNCTION identity.service_credential_guard();
CREATE TRIGGER service_credential_no_truncate BEFORE TRUNCATE ON identity.service_credential
  FOR EACH STATEMENT EXECUTE FUNCTION identity.no_truncate();

CREATE FUNCTION identity.service_credential_log() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  INSERT INTO identity.security_log (event_type, principal_id, actor, ref_id)
  VALUES (CASE TG_OP WHEN 'INSERT' THEN 'credential.issued' ELSE 'credential.revoked' END,
          NEW.principal_id, identity.acting(), NEW.id);
  RETURN NULL;
END
$$;
CREATE TRIGGER service_credential_log AFTER INSERT OR UPDATE ON identity.service_credential
  FOR EACH ROW EXECUTE FUNCTION identity.service_credential_log();

CREATE FUNCTION identity.principal_disabled_credentials() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  UPDATE identity.service_credential SET revoked_at = now() WHERE principal_id = NEW.id AND revoked_at IS NULL;
  RETURN NULL;
END
$$;
CREATE TRIGGER principal_disabled_credentials AFTER UPDATE OF state ON identity.principal
  FOR EACH ROW WHEN (OLD.state = 'active' AND NEW.state = 'disabled') EXECUTE FUNCTION identity.principal_disabled_credentials();

-- ---- one atomic way to find or create the person behind a provider's subject ----------------------------------------------
CREATE FUNCTION identity.provision_human(p_provider text, p_subject text) RETURNS uuid LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  found_link record;
  who        uuid;
BEGIN
  FOR attempt IN 1..2 LOOP
    SELECT e.principal_id, e.state AS link_state, p.state AS principal_state, p.kind INTO found_link
    FROM identity.external_identity e JOIN identity.principal p ON p.id = e.principal_id
    WHERE e.provider = p_provider AND e.subject = p_subject;
    IF FOUND THEN
      IF found_link.link_state <> 'active' OR found_link.principal_state <> 'active' OR found_link.kind <> 'human' THEN
        RAISE EXCEPTION 'identity: this person cannot be added' USING ERRCODE = '55000';
      END IF;
      RETURN found_link.principal_id;
    END IF;
    BEGIN
      INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id INTO who;
      INSERT INTO identity.external_identity (principal_id, provider, subject) VALUES (who, p_provider, p_subject);
      RETURN who;
    EXCEPTION WHEN unique_violation THEN
      NULL; -- somebody else linked it between the two statements: read theirs
    END;
  END LOOP;
  RAISE EXCEPTION 'identity: this person cannot be added' USING ERRCODE = '55000';
END
$$;

-- ---- revocation and changes in flight ------------------------------------------------------------------------------------
-- app.require holds a shared advisory lock on the principal (and on whoever delegated to it) until the change commits. Every
-- revocation takes the exclusive one. So either the change commits before the revocation does, or it waits and is refused:
-- nothing decided on authority that has since been revoked commits afterwards. Two that would wait on each other end as a
-- deadlock error for one of them.
CREATE OR REPLACE FUNCTION app.require(p_permission text) RETURNS void LANGUAGE plpgsql VOLATILE
SET search_path = pg_catalog
AS $$
DECLARE
  who   uuid;
  other uuid;
  d     text;
BEGIN
  who := app.current_principal();
  IF who IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock_shared(hashtextextended('mr.authority:' || who::text, 0));
    FOR other IN
      SELECT DISTINCT im.principal_id
      FROM app.delegation d2
      JOIN app.membership am ON am.tenant_id = d2.tenant_id AND am.id = d2.agent_membership AND am.principal_id = who
      JOIN app.membership im ON im.tenant_id = d2.tenant_id AND im.id = d2.initiator_membership
      WHERE d2.tenant_id = app.current_tenant() AND d2.revoked_at IS NULL AND now() < d2.expires_at
      ORDER BY 1
    LOOP
      PERFORM pg_advisory_xact_lock_shared(hashtextextended('mr.authority:' || other::text, 0));
    END LOOP;
  END IF;
  d := app.decide(p_permission); -- a new statement, so it sees everything committed while waiting above
  IF d = 'ALLOW' THEN
    RETURN;
  ELSIF d = 'REQUIRE_STEP_UP' THEN
    RAISE EXCEPTION 'step-up required: %', p_permission USING ERRCODE = '42501';
  END IF;
  RAISE EXCEPTION 'authorization denied: %', p_permission USING ERRCODE = '42501';
END
$$;

CREATE FUNCTION app.hold_membership_authority() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('mr.authority:' || OLD.principal_id::text, 0));
  RETURN NEW;
END
$$;
CREATE TRIGGER revocation_waits BEFORE UPDATE OF status ON app.membership
  FOR EACH ROW WHEN (OLD.status = 'active' AND NEW.status <> 'active') EXECUTE FUNCTION app.hold_membership_authority();

-- For a role assignment or a delegation: the principal behind the membership that loses something.
CREATE FUNCTION app.hold_assigned_authority() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  member uuid := (to_jsonb(OLD) ->> CASE TG_TABLE_NAME WHEN 'delegation' THEN 'agent_membership' ELSE 'membership_id' END)::uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('mr.authority:' || m.principal_id::text, 0))
  FROM app.membership m WHERE m.tenant_id = OLD.tenant_id AND m.id = member;
  RETURN NEW;
END
$$;
CREATE TRIGGER revocation_waits BEFORE UPDATE OF state ON app.role_assignment
  FOR EACH ROW WHEN (OLD.state = 'active' AND NEW.state <> 'active') EXECUTE FUNCTION app.hold_assigned_authority();
CREATE TRIGGER revocation_waits BEFORE UPDATE OF revoked_at ON app.delegation
  FOR EACH ROW WHEN (OLD.revoked_at IS NULL) EXECUTE FUNCTION app.hold_assigned_authority();

CREATE FUNCTION identity.hold_authority() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
DECLARE
  who text := to_jsonb(OLD) ->> CASE TG_TABLE_NAME WHEN 'privileged_grant' THEN 'requester'
                                                   WHEN 'platform_role' THEN 'principal_id' ELSE 'id' END;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('mr.authority:' || who, 0));
  RETURN NEW;
END
$$;
CREATE TRIGGER revocation_waits BEFORE UPDATE OF revoked_at ON identity.privileged_grant
  FOR EACH ROW WHEN (OLD.revoked_at IS NULL) EXECUTE FUNCTION identity.hold_authority();
CREATE TRIGGER revocation_waits BEFORE UPDATE OF revoked_at ON identity.platform_role
  FOR EACH ROW WHEN (OLD.revoked_at IS NULL) EXECUTE FUNCTION identity.hold_authority();
CREATE TRIGGER revocation_waits BEFORE UPDATE OF state ON identity.principal
  FOR EACH ROW WHEN (OLD.state = 'active' AND NEW.state <> 'active') EXECUTE FUNCTION identity.hold_authority();

-- ---- the access decision, unchanged except that it will not answer from a fixed snapshot ---------------------------------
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
  -- under repeatable read a revocation committed after the first statement would not be seen
  IF current_setting('transaction_isolation') = 'repeatable read' THEN
    RAISE EXCEPTION 'access decisions need read committed or serializable' USING ERRCODE = '25001';
  END IF;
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

RESET ROLE;

-- ---- grants: least privilege -----------------------------------------------------------------------------------------------
REVOKE ALL ON identity.security_log, identity.service_credential FROM PUBLIC;
REVOKE ALL ON FUNCTION identity.provision_human(text, text), identity.acting() FROM PUBLIC;
GRANT SELECT, INSERT (event_type, principal_id, actor, tenant_id, ref_id, detail) ON identity.security_log TO mr_identity;
GRANT SELECT ON identity.security_log TO mr_app;
GRANT EXECUTE ON FUNCTION identity.provision_human(text, text), identity.acting() TO mr_identity;
GRANT SELECT, INSERT (principal_id, secret_hash, label, expires_at) ON identity.service_credential TO mr_identity;
GRANT UPDATE (revoked_at) ON identity.service_credential TO mr_identity;

COMMIT;
