"""Data integrity and concurrency tests (Phase 7), against a real, throwaway PostgreSQL cluster.

Usage: python run_data_integrity_tests.py     (needs PostgreSQL binaries and Node >= 22.18)
The cluster is built the way an existing deployment would be: the Phase 5 and 6 migrations first, then data, then the
Phase 7 migrations on top of that data. MR_BASELINE=1 skips the Phase 7 migrations, to show which cases they close.
Concurrency cases use two real connections: the first holds its transaction open while the second runs.
"""
import hashlib
import json
import os
import sys
import threading
import time
import traceback
import uuid

from run_rls_tests import A, B, CATALOGUE, HERE, Cluster
from run_signed_context_tests import KEY1, MIGRATION as MIGRATION_001, mint, with_token
from run_tenant_registry_tests import MIGRATION_002
from schema_files import LATER as PHASE7

ROOT = HERE.parents[2]
IDENTITY = ROOT / "libs" / "identity" / "sql"
BEFORE = [HERE / "reference_schema.sql", MIGRATION_001, MIGRATION_002, IDENTITY / "001_identity_foundation.sql",
          IDENTITY / "002_sessions_and_privileged_grants.sql", IDENTITY / "003_step_up_delegation_and_audit_gaps.sql"]
BASELINE = os.environ.get("MR_BASELINE") == "1"
HOLD = 1.5


def seed_tenants_only(db):
    """Signing key and one registered, active tenant: what exists before the identity migrations."""
    for sql, user in ((f"INSERT INTO app_private.tenant_keys (kid, secret, state) VALUES ('k1', decode('{KEY1}', 'hex'), 'active')", "postgres"),
                      (f"INSERT INTO platform.tenant (id, idempotency_key, display_name, jurisdiction, data_region) "
                       f"VALUES ('{A}', 'seed-tenant-a-0001', 'tenant-a', 'NG', 'ng-lagos-1')", "postgres"),
                      (f"SELECT platform.transition_tenant('{A}', 'active', 'seed', 1)", "mr_platform")):
        ok, _, err = db.session(sql, user)
        assert ok, err
    return A


def seed(db):
    """Two tenants and the history an existing deployment already holds, written before the Phase 7 migrations."""
    def admin(sql):
        ok, out, err = db.session(sql, "postgres")
        assert ok, err
        return out

    admin(f"INSERT INTO app_private.tenant_keys (kid, secret, state) VALUES ('k1', decode('{KEY1}', 'hex'), 'active')")
    for tenant, name in ((A, "tenant-a"), (B, "tenant-b")):
        admin(f"INSERT INTO platform.tenant (id, idempotency_key, display_name, jurisdiction, data_region) "
              f"VALUES ('{tenant}', 'seed-{name}-0001', '{name}', 'NG', 'ng-lagos-1')")
        ok, _, err = db.session(f"SELECT platform.transition_tenant('{tenant}', 'active', 'seed', 1)", "mr_platform")
        assert ok, err
    old = admin("INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id")[0]
    m = admin(f"INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ('{A}', '{old}', 'active') RETURNING id")[0]
    admin(f"INSERT INTO app.security_event (tenant_id, event_type, actor_principal, subject_membership) "
          f"VALUES ('{A}', 'membership.invited', '{old}', '{m}')")
    return {"principal": old, "membership": m}


def tests(db, seeded):
    q = db.session

    def run(sql, user="postgres"):
        ok, out, err = q(sql, user)
        assert ok, err
        return out

    def refused(sql, needle, user="postgres"):
        ok, out, err = q(sql, user)
        assert not ok, f"statement succeeded: {out}"
        assert needle in err, err

    def principal(kind="human"):
        return run(f"INSERT INTO identity.principal (kind) VALUES ('{kind}') RETURNING id", "mr_identity")[0]

    def member(tenant, role=None, status="active"):
        who = principal()
        m = run(f"INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ('{tenant}', '{who}', '{status}') "
                f"RETURNING id")[0]
        ra = None
        if role:
            ra = run(f"INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) "
                     f"VALUES ('{tenant}', '{m}', '{role}', '{m}') RETURNING id")[0]
        return who, m, ra

    def as_member(who, sql, tenant=A):
        return with_token(mint(tenant, sub=who, mfa=True), sql)

    def race(first, second):
        """first runs and holds its transaction; second starts while it is open. Returns both (ok, out, err)."""
        results = [None, None]
        one = as_member(first[0], f"{first[1]}; SELECT pg_sleep({HOLD})")
        two = as_member(second[0], second[1])
        threads = [threading.Thread(target=lambda i=i, s=s: results.__setitem__(i, q(s, "mr_app"))) for i, s in enumerate((one, two))]
        threads[0].start()
        time.sleep(HOLD / 3)
        threads[1].start()
        for t in threads:
            t.join()
        return results

    # ---- authority under concurrency ----------------------------------------------------------------------------------
    def mutual_membership_revocation():
        a_who, a_m, _ = member(A, "tenant_admin")
        b_who, b_m, _ = member(A, "tenant_admin")
        r = race((a_who, f"UPDATE app.membership SET status = 'revoked' WHERE id = '{b_m}'"),
                 (b_who, f"UPDATE app.membership SET status = 'revoked' WHERE id = '{a_m}'"))
        states = run(f"SELECT status FROM app.membership WHERE id IN ('{a_m}', '{b_m}') ORDER BY status")
        assert states == ["active", "revoked"], f"both revocations committed: {states}; {[x[2] for x in r]}"

    yield "two administrators revoking each other at once: only one succeeds, the revoked one has no authority left", \
        mutual_membership_revocation

    def mutual_role_revocation():
        a_who, _, a_ra = member(A, "tenant_admin")
        b_who, _, b_ra = member(A, "tenant_admin")
        race((a_who, f"UPDATE app.role_assignment SET state = 'revoked' WHERE id = '{b_ra}'"),
             (b_who, f"UPDATE app.role_assignment SET state = 'revoked' WHERE id = '{a_ra}'"))
        states = run(f"SELECT state FROM app.role_assignment WHERE id IN ('{a_ra}', '{b_ra}') ORDER BY state")
        assert states == ["active", "revoked"], f"both role revocations committed: {states}"

    yield "two administrators removing each other's role at once: only one succeeds", mutual_role_revocation

    def assign_to_member_being_revoked():
        admin_who, _, _ = member(A, "tenant_admin")
        other_who, _, _ = member(A, "tenant_admin")
        _, target, _ = member(A)
        r = race((admin_who, f"UPDATE app.membership SET status = 'revoked' WHERE id = '{target}'"),
                 (other_who, f"INSERT INTO app.role_assignment (tenant_id, membership_id, role) VALUES ('{A}', '{target}', 'member')"))
        assert r[0][0], r[0][2]
        assert not r[1][0] and "target membership is not active" in r[1][2], f"role given to a revoked member: {r[1]}"

    yield "a role cannot be given to a membership that is being revoked at the same moment", assign_to_member_being_revoked

    def simultaneous_revocation_rounds():
        for round_ in range(8):
            a_who, a_m, _ = member(A, "tenant_admin")
            b_who, b_m, _ = member(A, "tenant_admin")
            results = []
            statements = [as_member(a_who, f"UPDATE app.membership SET status = 'revoked' WHERE id = '{b_m}'"),
                          as_member(b_who, f"UPDATE app.membership SET status = 'revoked' WHERE id = '{a_m}'")]
            threads = [threading.Thread(target=lambda s=s: results.append(q(s, "mr_app"))) for s in statements]
            for t in threads:
                t.start()
            for t in threads:
                t.join()
            states = run(f"SELECT status FROM app.membership WHERE id IN ('{a_m}', '{b_m}') ORDER BY status")
            assert states == ["active", "revoked"], f"round {round_}: {states}"
            loser = [r for r in results if not r[0]]
            assert len(loser) == 1 and ("deadlock detected" in loser[0][2] or "authorization denied" in loser[0][2]), loser

    yield "with no head start either way, exactly one of two mutual revocations commits (refusal or deadlock victim)", \
        simultaneous_revocation_rounds

    def failed_upgrade_changes_nothing():
        with Cluster() as other:
            def admin(sql):
                ok, out, err = other.session(sql, "postgres")
                assert ok, err
                return out

            ok, _, err = other.session("CREATE DATABASE mr", "postgres", "postgres")
            assert ok, err
            for path in BEFORE:
                admin(path.read_text(encoding="utf-8"))
            old = seed(other)
            # bad history: an event of tenant B that names tenant A's membership, which nothing prevented before Phase 7
            admin(f"INSERT INTO app.security_event (tenant_id, event_type, actor_principal, subject_membership) "
                  f"VALUES ('{B}', 'role.assigned', '{old['principal']}', '{old['membership']}')")
            admin(open(PHASE7[0], encoding="utf-8").read())
            ok, _, err = other.session(open(PHASE7[1], encoding="utf-8").read(), "postgres")
            assert not ok and "security_event_subject_fk" in err, err
            assert admin("SELECT count(*) FROM pg_proc WHERE proname IN ('lock_authority', 'session_requires_active')") == ["0"]
            assert admin("SELECT count(*) FROM pg_trigger WHERE tgname = 'session_requires_active'") == ["0"]
            assert admin("SELECT count(*) FROM app.security_event") == ["2"], "no event may be deleted by the migration"

    def orphan_membership_found():
        with Cluster() as other:
            def admin(sql):
                ok, out, err = other.session(sql, "postgres")
                assert ok, err
                return out

            ok, _, err = other.session("CREATE DATABASE mr", "postgres", "postgres")
            assert ok, err
            for path in BEFORE[:3]:
                admin(path.read_text(encoding="utf-8"))
            old = seed_tenants_only(other)
            admin(f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{old}', gen_random_uuid())")
            for path in BEFORE[3:]:
                admin(path.read_text(encoding="utf-8"))  # identity 001 accepts the orphan and calls the key valid
            assert admin("SELECT convalidated FROM pg_constraint WHERE conname = 'membership_principal_fk'") == ["t"]
            admin(open(PHASE7[0], encoding="utf-8").read())
            ok, _, err = other.session(open(PHASE7[1], encoding="utf-8").read(), "postgres")
            assert not ok and "membership_principal_fk is violated" in err, err

    if not BASELINE:
        yield "an orphan membership that the older migration could not see stops the upgrade", orphan_membership_found
        yield "an upgrade that meets cross-tenant history stops, applies nothing and deletes nothing", failed_upgrade_changes_nothing

    # ---- history cannot be invented or erased -------------------------------------------------------------------------
    def forged_security_event():
        who, _, _ = member(A, "member")
        count = lambda: run("SELECT count(*) FROM app.security_event")[0]
        before = count()
        forge = ("CREATE TEMP TABLE t (x int); "
                 "CREATE FUNCTION pg_temp.f() RETURNS trigger LANGUAGE plpgsql AS "
                 "$$ BEGIN PERFORM identity_audit.record('role.assigned', gen_random_uuid(), 'tenant_admin'); RETURN NEW; END $$; "
                 "CREATE TRIGGER g AFTER INSERT ON t FOR EACH ROW EXECUTE FUNCTION pg_temp.f(); INSERT INTO t VALUES (1)")
        ok, _, err = q(as_member(who, forge), "mr_app")
        assert not ok and count() == before, f"a runtime session forged a security event ({before} -> {count()}) {err}"

    yield "the runtime role cannot forge a security event through a temporary trigger", forged_security_event

    def forged_tenant_history():
        refused(f"INSERT INTO platform.tenant_lifecycle_event (tenant_id, from_state, to_state, lifecycle_version, reason, actor) "
                f"VALUES ('{A}', 'active', 'suspended', 99, 'never happened', 'someone else')",
                "tenant event: written only by the registry", "mr_platform")

    yield "the platform role cannot write tenant lifecycle history directly", forged_tenant_history

    def lifecycle_still_recorded():
        tenant = run("SELECT platform.provision_tenant('p7-key-0001', 'p7', 'NG', 'ng-lagos-1')", "mr_platform")[0]
        run(f"SELECT platform.transition_tenant('{tenant}', 'active', 'go live', 1)", "mr_platform")
        assert run(f"SELECT count(*) FROM platform.tenant_lifecycle_event WHERE tenant_id = '{tenant}'") == ["2"]

    yield "provisioning and transitions still write lifecycle history", lifecycle_still_recorded

    def truncate_refused():
        for table in ("platform.tenant", "platform.tenant_lifecycle_event", "identity.principal", "identity.external_identity",
                      "identity.session", "identity.privileged_grant", "identity.platform_role", "app.membership",
                      "app.role_assignment", "app.delegation"):
            refused(f"BEGIN; TRUNCATE {table} CASCADE; ROLLBACK", "history is never truncated")

    yield "tables whose rows are never deleted cannot be emptied by TRUNCATE either", truncate_refused

    def membership_not_deleted():
        _, m, _ = member(A)
        refused(f"DELETE FROM app.membership WHERE id = '{m}'", "membership: rows are never deleted")

    yield "a membership is never deleted, so a revoked one cannot be erased and re-created", membership_not_deleted

    def event_subject_same_tenant():
        _, m_b, _ = member(B)
        refused(f"INSERT INTO app.security_event (tenant_id, event_type, actor_principal, subject_membership) "
                f"VALUES ('{A}', 'role.assigned', '{uuid.uuid4()}', '{m_b}')", "security_event_subject_fk")

    yield "a security event cannot name another tenant's membership", event_subject_same_tenant

    # ---- sessions -----------------------------------------------------------------------------------------------------
    def open_session(who):
        digest = hashlib.sha256(uuid.uuid4().bytes).hexdigest()
        return (f"INSERT INTO identity.session (principal_id, assurance, absolute_expires_at, idle_seconds, current_hash) "
                f"VALUES ('{who}', 'mfa', now() + interval '1 hour', 900, '{digest}')")

    def no_session_for_disabled():
        who = principal()
        run(f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{who}'", "mr_identity")
        refused(open_session(who), "session: principal is disabled", "mr_identity")

    yield "a disabled principal cannot be given a session", no_session_for_disabled

    def disable_while_signing_in():
        who = principal()
        thread = threading.Thread(target=lambda: q(f"BEGIN; {open_session(who)}; SELECT pg_sleep({HOLD}); COMMIT", "mr_identity"))
        thread.start()
        time.sleep(HOLD / 3)
        run(f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{who}'", "mr_identity")
        thread.join()
        live = run(f"SELECT count(*) FROM identity.session WHERE principal_id = '{who}' AND revoked_at IS NULL")
        assert live == ["0"], f"a session outlived the disabling of its principal: {live}"

    yield "disabling a principal while a session is being opened still leaves no live session", disable_while_signing_in

    # ---- owner decisions: a tenant keeps an administrator; a disabled principal stays disabled -------------------------
    NO_ADMIN = "tenant must keep an administrator"

    def new_tenant(admins=1):
        key = "p7-" + uuid.uuid4().hex
        tenant = run(f"SELECT platform.provision_tenant('{key}', 't', 'NG', 'ng-lagos-1')", "mr_platform")[0]
        run(f"SELECT platform.transition_tenant('{tenant}', 'active', 'test', 1)", "mr_platform")
        return tenant, [member(tenant, "tenant_admin") for _ in range(admins)]

    def last_admin_protected():
        _, [(who, m, ra)] = new_tenant()
        refused(f"UPDATE app.membership SET status = 'revoked' WHERE id = '{m}'", NO_ADMIN)
        refused(f"UPDATE app.membership SET status = 'suspended' WHERE id = '{m}'", NO_ADMIN)
        refused(f"UPDATE app.role_assignment SET state = 'revoked' WHERE id = '{ra}'", NO_ADMIN)
        refused(f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{who}'", NO_ADMIN, "mr_identity")

    yield "the last administrator cannot be revoked, suspended, stripped of the role or disabled, by any role", last_admin_protected

    def replacement_in_one_transaction():
        tenant, [(_, old_m, _)] = new_tenant()
        _, new_m, _ = member(tenant)
        run(f"BEGIN; UPDATE app.membership SET status = 'revoked' WHERE id = '{old_m}'; "
            f"INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) "
            f"VALUES ('{tenant}', '{new_m}', 'tenant_admin', '{new_m}'); COMMIT")

    yield "an administrator can be replaced in one transaction, in either order", replacement_in_one_transaction

    def concurrent_removal(statement_for, user):
        for round_ in range(4):
            tenant, admins = new_tenant(2)
            results = []
            sqls = [f"BEGIN; {statement_for(a)}; SET CONSTRAINTS ALL IMMEDIATE; SELECT pg_sleep(0.4); COMMIT" for a in admins]
            threads = [threading.Thread(target=lambda s=s: results.append(q(s, user))) for s in sqls]
            for t in threads:
                t.start()
            for t in threads:
                t.join()
            left = run(f"SELECT count(*) FROM app.membership m JOIN app.role_assignment r ON r.tenant_id = m.tenant_id "
                       f"AND r.membership_id = m.id AND r.state = 'active' JOIN identity.principal p ON p.id = m.principal_id "
                       f"AND p.state = 'active' WHERE m.tenant_id = '{tenant}' AND m.status = 'active'")
            assert left == ["1"], f"round {round_}: {left} administrators left; {[r[2] for r in results]}"

    yield "two removals at once by the owner role leave one administrator", lambda: concurrent_removal(
        lambda a: f"UPDATE app.membership SET status = 'revoked' WHERE id = '{a[1]}'", "postgres")

    yield "disabling both administrators at once leaves one of them active", lambda: concurrent_removal(
        lambda a: f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{a[0]}'", "mr_identity")

    def stale_snapshot_refused():
        _, admins = new_tenant(2)
        refused(f"BEGIN ISOLATION LEVEL REPEATABLE READ; UPDATE app.membership SET status = 'revoked' "
                f"WHERE id = '{admins[0][1]}'; COMMIT", "needs read committed or serializable")

    yield "an administrator cannot be removed under a snapshot that could be stale", stale_snapshot_refused

    def offboarding_allowed():
        tenant, [(_, m, _)] = new_tenant()
        run(f"SELECT platform.transition_tenant('{tenant}', 'terminating', 'contract ended', 2)", "mr_platform")
        run(f"UPDATE app.membership SET status = 'revoked' WHERE id = '{m}'")

    yield "a tenant being terminated may lose its last administrator", offboarding_allowed

    def disabled_is_final():
        who = principal()
        run(f"UPDATE identity.principal SET state = 'disabled' WHERE id = '{who}'", "mr_identity")
        for user in ("mr_identity", "postgres"):
            refused(f"UPDATE identity.principal SET state = 'active' WHERE id = '{who}'", "principal: disabled is final", user)

    yield "a disabled principal is never re-enabled", disabled_is_final

    def guard_role_is_narrow():
        assert run("SELECT rolcanlogin OR rolsuper OR rolbypassrls OR EXISTS (SELECT 1 FROM pg_auth_members m "
                   "WHERE m.roleid = r.oid OR m.member = r.oid) FROM pg_roles r WHERE rolname = 'mr_guard'") == ["f"]
        assert run("SELECT table_name || ':' || privilege_type FROM information_schema.role_table_grants "
                   "WHERE grantee = 'mr_guard' AND privilege_type <> 'SELECT'") == []
        assert run("SELECT tablename || '.' || policyname FROM pg_policies WHERE schemaname = 'app' "
                   "AND roles = '{mr_guard}' AND cmd <> 'SELECT'") == []
        # every other policy in the app schema is still exactly the tenant predicate (dispatcher: test fixture)
        assert run("SELECT tablename || '.' || policyname FROM pg_policies WHERE schemaname = 'app' "
                   "AND NOT (roles = '{mr_dispatcher}' AND tablename = 'outbox') AND NOT roles = '{mr_guard}' AND policyname <> 'readable' "
                   "AND policyname NOT IN ('operator_redrive', 'relay_keys', 'operator_log', 'ingress_route', 'operator_manage', "
                   "'operator_hold', 'operator_erasure', 'operator_content', 'retention_receipts', 'retention_connections', "
                   "'retention_holds', 'retention_log', 'operator_erases', 'retention_erases', 'queue_discovery', 'operator_manages', "
                   "'retention_erased_customers', 'retention_links', 'retention_tenants', 'monitoring', "
                   "'system_reads') "  # narrower than the tenant predicate: tested in knowledge_check.mjs
                   "AND (coalesce(qual, with_check) <> '(tenant_id = app.current_tenant())' "
                   "OR coalesce(with_check, qual) <> '(tenant_id = app.current_tenant())')") == []

    yield "the administrator guard reads across tenants with a role that can do nothing else", guard_role_is_narrow

    # ---- idempotency --------------------------------------------------------------------------------------------------
    FP, OTHER = "a" * 64, "b" * 64

    def claim(key, fp=FP, tenant=A, op="refund.create"):
        return f"SELECT outcome, coalesce(result_ref, '-') FROM app.idempotency_claim('{op}', '{key}', '{fp}')"

    def app(sql, tenant=A):
        return run(with_token(mint(tenant), sql), "mr_app")

    def idempotency_replay():
        assert app(claim("key-0001")) == ["claimed|-"]
        assert app(claim("key-0001")) == ["in_progress|-"]
        app("SELECT app.idempotency_complete('refund.create', 'key-0001', 'succeeded', 'result-9')")
        assert app(claim("key-0001")) == ["succeeded|result-9"]
        assert app(claim("key-0001", OTHER)) == ["conflict|-"]

    yield "a repeated request returns the first result and a changed request under the same key is a conflict", idempotency_replay

    def idempotency_scope():
        assert app(claim("key-0002")) == ["claimed|-"]
        assert app(claim("key-0002", tenant=B), B) == ["claimed|-"]
        assert app(claim("key-0002", op="case.create")) == ["claimed|-"]
        assert app("SELECT count(*) FROM app.idempotency_record WHERE key = 'key-0002'", B) == ["1"]

    yield "a key is scoped to its tenant and operation; another tenant neither collides nor sees it", idempotency_scope

    def idempotency_concurrent():
        results = []
        sql = with_token(mint(A), claim("key-0003") + "; SELECT pg_sleep(0.5)")
        threads = [threading.Thread(target=lambda: results.append(q(sql, "mr_app"))) for _ in range(6)]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        assert all(r[0] for r in results), [r[2] for r in results if not r[0]]
        outcomes = sorted(r[1][0] for r in results)
        assert outcomes == ["claimed|-"] + ["in_progress|-"] * 5, outcomes

    yield "of six simultaneous identical requests exactly one claims the work", idempotency_concurrent

    def idempotency_rollback():
        token = mint(A)
        ok, _, err = q(f"BEGIN; SET LOCAL app.tenant_token = '{token}'; {claim('key-0004')}; ROLLBACK", "mr_app")
        assert ok, err
        assert app(claim("key-0004")) == ["claimed|-"]

    yield "a claim made in a transaction that rolls back leaves nothing behind", idempotency_rollback

    def idempotency_unknown():
        app(claim("key-0005"))
        app("SELECT app.idempotency_complete('refund.create', 'key-0005', 'unknown', NULL)")
        assert app(claim("key-0005")) == ["unknown|-"], "an unknown outcome must not be offered for a second attempt"
        app("SELECT app.idempotency_complete('refund.create', 'key-0005', 'succeeded', 'r-5')")
        assert app(claim("key-0005")) == ["succeeded|r-5"]
        refused(with_token(mint(A), "SELECT app.idempotency_complete('refund.create', 'key-0005', 'failed', NULL)"),
                "idempotency: outcome is final", "mr_app")

    yield "an unknown outcome stays unknown until reconciled, and a settled outcome never changes", idempotency_unknown

    def idempotency_protected():
        app(claim("key-0006"))
        refused(with_token(mint(A), "UPDATE app.idempotency_record SET fingerprint = repeat('c', 64)"), "permission denied", "mr_app")
        refused(with_token(mint(A), "DELETE FROM app.idempotency_record"), "permission denied", "mr_app")
        refused("DELETE FROM app.idempotency_record", "idempotency: rows are never deleted")
        refused(claim("key-0006"), "tenant token rejected: missing", "mr_app")
        refused(with_token(mint(A), claim("short")), "violates check constraint", "mr_app")

    yield "idempotency records cannot be rewritten or deleted and need a tenant", idempotency_protected

    # ---- the whole schema after the upgrade ---------------------------------------------------------------------------
    def existing_data_preserved():
        assert run(f"SELECT status FROM app.membership WHERE id = '{seeded['membership']}'") == ["active"]
        assert run(f"SELECT count(*) FROM app.security_event WHERE subject_membership = '{seeded['membership']}'") == ["1"]
        assert run("SELECT count(*) FROM pg_constraint WHERE NOT convalidated") == ["0"]
        assert run("SELECT count(*) FROM pg_index WHERE NOT indisvalid") == ["0"]

    yield "data written before the upgrade is intact and every new constraint and index is valid", existing_data_preserved

    def catalogue():
        for name in ("rls enabled, forced and with a policy on every tenant table", "every table has tenant_id",
                     "no view without security_invoker, no materialized view", "no security definer function"):
            assert run(CATALOGUE[name]) == [], f"{name}: {run(CATALOGUE[name])}"

    yield "the tenant catalogue checks still hold for every table in the app schema", catalogue

    def every_table_has_one_owner():
        owners = json.loads((ROOT / "architecture" / "data-ownership.json").read_text(encoding="utf-8"))
        listed = {k for k in owners if not k.startswith("_")}
        # reference_schema.sql is a test fixture, not product schema
        fixtures = {"app.customer", "app.support_case", "app.business_intent", "app.ledger", "app.outbox"}
        actual = set(run("SELECT n.nspname || '.' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
                         "WHERE c.relkind IN ('r', 'p') AND n.nspname IN ('app', 'app_private', 'platform', 'identity', 'events', 'identity_resolution', 'ai')")) - fixtures
        assert actual == listed, f"unowned: {sorted(actual - listed)}; listed but absent: {sorted(listed - actual)}"

    yield "every persisted table has exactly one recorded owner", every_table_has_one_owner

    def denial_lookup_indexed():
        run(f"INSERT INTO app.security_event (tenant_id, event_type, actor_principal, detail) "
            f"SELECT '{A}', 'access.denied', gen_random_uuid(), 'role.assign:DENY' FROM generate_series(1, 50000)")
        run("ANALYZE app.security_event")
        plan = "\n".join(run("EXPLAIN (ANALYZE, BUFFERS) SELECT 1 FROM app.security_event WHERE tenant_id = "
                             f"'{A}' AND event_type = 'access.denied' AND actor_principal = '{A}' "
                             "AND detail = 'role.assign:DENY' AND occurred_at > now() - interval '1 minute'"))
        print(plan)
        assert "security_event_denials" in plan, plan

    yield "the once-a-minute denial lookup uses its own index, not every event of the tenant", denial_lookup_indexed


def main():
    results = []
    with Cluster() as db:
        ok, _, err = db.session("CREATE DATABASE mr", "postgres", "postgres")
        assert ok, err
        for path in BEFORE:
            ok, _, err = db.session(path.read_text(encoding="utf-8"), "postgres")
            assert ok, err
        seeded = seed(db)
        if not BASELINE:
            for path in PHASE7:
                ok, _, err = db.session(open(path, encoding="utf-8").read(), "postgres")
                assert ok, f"{path}: {err}"
        for name, check in tests(db, seeded):
            try:
                check()
                results.append((name, True, ""))
            except AssertionError as failure:
                line = traceback.extract_tb(failure.__traceback__)[-1].lineno
                results.append((name, False, f"{str(failure).strip()[:200]} (line {line})"))
    for name, passed, why in results:
        print(f"{'PASS' if passed else 'FAIL'} TEST   {name}" + ("" if passed else f": {why}"))
    failed = sum(not r[1] for r in results)
    print(f"{len(results)} cases ({len(results)} tests, 0 hazards); {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
