-- migration: 005_tenant_keeps_administrator
-- domain: identity and access (BC-02)
-- purpose: owner decisions of 2026-12-21: a tenant never loses its last human administrator, and a disabled principal is never re-enabled
-- compatibility: contract
-- recovery: forward-only: removing a last administrator and re-enabling a principal are now refused. Appoint the replacement first (or in the same transaction); for a returning person create a new principal
-- tenant-impact: high
-- security-review: Phase 7 doc 10 section 1; adds a read-only cross-tenant role (mr_guard) used by one trigger function; independent review pending
-- Applied after identity 004, as a superuser. Runs in one transaction: it applies completely or not at all.
-- A tenant that already has no administrator is not changed; the runbook lists such tenants.

BEGIN;

-- The check must see a tenant's administrators whoever makes the change (mr_identity cannot read memberships, and the owner role
-- sees nothing under forced row security), so it runs as a role that can only read the few columns it needs.
CREATE ROLE mr_guard NOLOGIN NOSUPERUSER NOBYPASSRLS NOCREATEROLE NOCREATEDB;
CREATE SCHEMA identity_guard AUTHORIZATION mr_guard;
REVOKE ALL ON SCHEMA identity_guard FROM PUBLIC;
GRANT USAGE ON SCHEMA app, identity, platform TO mr_guard;
GRANT SELECT (tenant_id, id, principal_id, status) ON app.membership TO mr_guard;
GRANT SELECT (tenant_id, membership_id, role, state) ON app.role_assignment TO mr_guard;
GRANT SELECT (id, kind, state) ON identity.principal TO mr_guard;
GRANT SELECT (id, state) ON platform.tenant TO mr_guard;
CREATE POLICY administrator_guard ON app.membership FOR SELECT TO mr_guard USING (true);
CREATE POLICY administrator_guard ON app.role_assignment FOR SELECT TO mr_guard USING (true);
CREATE POLICY administrator_guard ON identity.principal FOR SELECT TO mr_guard USING (true);

SET ROLE mr_guard;

-- Trigger only: it cannot be called, and nobody else can attach it to a table. Deferred to commit, so that a replacement made in
-- the same transaction counts. The per-tenant advisory lock makes simultaneous removals take turns; each then sees the other's.
CREATE FUNCTION identity_guard.keep_administrator() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog
AS $$
DECLARE
  affected uuid[];
  t        uuid;
BEGIN
  IF TG_TABLE_NAME = 'membership' THEN
    SELECT array_agg(m.tenant_id) INTO affected
    FROM app.membership m
    JOIN identity.principal p ON p.id = m.principal_id AND p.kind = 'human'
    JOIN app.role_assignment r ON r.tenant_id = m.tenant_id AND r.membership_id = m.id AND r.role = 'tenant_admin' AND r.state = 'active'
    WHERE m.tenant_id = OLD.tenant_id AND m.id = OLD.id;
  ELSIF TG_TABLE_NAME = 'role_assignment' THEN
    SELECT array_agg(m.tenant_id) INTO affected
    FROM app.membership m JOIN identity.principal p ON p.id = m.principal_id AND p.kind = 'human'
    WHERE m.tenant_id = OLD.tenant_id AND m.id = OLD.membership_id;
  ELSE
    SELECT array_agg(DISTINCT m.tenant_id ORDER BY m.tenant_id) INTO affected -- ordered: two disables lock in the same order
    FROM app.membership m
    JOIN app.role_assignment r ON r.tenant_id = m.tenant_id AND r.membership_id = m.id AND r.role = 'tenant_admin' AND r.state = 'active'
    WHERE m.principal_id = OLD.id AND m.status = 'active' AND OLD.kind = 'human';
  END IF;

  IF affected IS NULL THEN
    RETURN NULL;
  END IF;
  -- A repeatable-read snapshot would not show a removal committed by another transaction while we waited for the lock.
  IF current_setting('transaction_isolation') = 'repeatable read' THEN
    RAISE EXCEPTION 'removing an administrator needs read committed or serializable' USING ERRCODE = '25001';
  END IF;

  FOREACH t IN ARRAY affected LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('mr.tenant_administrators:' || t::text, 0));
    IF EXISTS (SELECT 1 FROM platform.tenant x WHERE x.id = t AND x.state IN ('terminating', 'terminated')) THEN
      CONTINUE; -- offboarding removes everyone
    END IF;
    IF NOT EXISTS (
         SELECT 1 FROM app.membership m
         JOIN app.role_assignment r ON r.tenant_id = m.tenant_id AND r.membership_id = m.id AND r.role = 'tenant_admin' AND r.state = 'active'
         JOIN identity.principal p ON p.id = m.principal_id AND p.kind = 'human' AND p.state = 'active'
         WHERE m.tenant_id = t AND m.status = 'active') THEN
      RAISE EXCEPTION 'tenant must keep an administrator' USING ERRCODE = '55000';
    END IF;
  END LOOP;
  RETURN NULL;
END
$$;
REVOKE ALL ON FUNCTION identity_guard.keep_administrator() FROM PUBLIC;

RESET ROLE;

CREATE CONSTRAINT TRIGGER keep_administrator AFTER UPDATE OF status ON app.membership
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.status = 'active' AND NEW.status <> 'active') EXECUTE FUNCTION identity_guard.keep_administrator();
CREATE CONSTRAINT TRIGGER keep_administrator AFTER UPDATE OF state ON app.role_assignment
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.role = 'tenant_admin' AND OLD.state = 'active' AND NEW.state <> 'active') EXECUTE FUNCTION identity_guard.keep_administrator();
CREATE CONSTRAINT TRIGGER keep_administrator AFTER UPDATE OF state ON identity.principal
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.state = 'active' AND NEW.state <> 'active') EXECUTE FUNCTION identity_guard.keep_administrator();

SET ROLE mr_owner;

CREATE FUNCTION identity.principal_disabled_is_final() RETURNS trigger LANGUAGE plpgsql
SET search_path = pg_catalog
AS $$
BEGIN
  RAISE EXCEPTION 'principal: disabled is final' USING ERRCODE = '55000';
END
$$;
CREATE TRIGGER principal_disabled_is_final BEFORE UPDATE OF state ON identity.principal
  FOR EACH ROW WHEN (OLD.state = 'disabled' AND NEW.state <> 'disabled')
  EXECUTE FUNCTION identity.principal_disabled_is_final();

RESET ROLE;

COMMIT;
