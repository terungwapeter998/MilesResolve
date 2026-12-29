"""Tenant registry tests (Phase 5, doc 02/22): lifecycle enforced inside PostgreSQL.

Usage: python run_tenant_registry_tests.py     (needs PostgreSQL binaries and Node >= 22.18)
Loads the reference schema, migration 001 (signed context) and migration 002 (registry), then attacks them as the
real runtime roles. TEST cases must hold; HAZARD cases pass when a known weakness is reproduced.
"""
import os
import subprocess
import sys
import threading
import time
import uuid

from run_rls_tests import A, B, CATALOGUE, HERE, Cluster
from run_signed_context_tests import KEY1, MIGRATION as MIGRATION_001, mint, with_token

# MR_MIGRATION_002 lets the mutation checks run a deliberately broken copy; CI never sets it.
MIGRATION_002 = __import__("pathlib").Path(os.environ.get("MR_MIGRATION_002") or HERE.parents[2] / "libs" / "tenant-context" / "sql" / "002_tenant_registry.sql")
EMAILS = "SELECT email FROM app.customer ORDER BY email"
REFERENCE_TABLES = ["business_intent", "customer", "ledger", "outbox", "support_case"]
CATALOGUE_CHECKS = [n for n in CATALOGUE if n != "no security definer function"]


def tests(db):
    q = db.session

    def admin(sql):
        ok, out, err = q(sql, "postgres")
        assert ok, err
        return out

    def plat(sql):
        ok, out, err = q(sql, "mr_platform")
        assert ok, err
        return out

    def sees(sql, expected, user="mr_app"):
        ok, out, err = q(sql, user)
        assert ok, err
        assert out == expected, f"expected {expected}, got {out}"

    def refused(sql, needle, user="mr_app"):
        ok, out, err = q(sql, user)
        assert not ok, f"statement succeeded: {out}"
        assert needle in err, err

    def popen(sql, user="mr_platform"):
        return subprocess.Popen(
            [str(db.bin / "psql"), "-h", "127.0.0.1", "-p", str(db.port), "-U", user, "-d", "mr",
             "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, encoding="utf-8")

    def finish(proc, sql):
        out, err = proc.communicate(sql)
        return proc.returncode == 0, [x for x in out.splitlines() if x], err

    def new_tenant(label):
        return plat(f"SELECT platform.provision_tenant('key-{label}-{uuid.uuid4().hex[:8]}', '{label}', 'NG', 'ng-lagos-1')")[0]

    def move(tenant, to, version, reason="test"):
        return plat(f"SELECT platform.transition_tenant('{tenant}', '{to}', '{reason}', {version})")

    def state(tenant):
        return plat(f"SELECT state || ',' || lifecycle_version FROM platform.tenant WHERE id = '{tenant}'")[0]

    ok, _, err = q(f"INSERT INTO app_private.tenant_keys (kid, secret, state) VALUES "
                   f"('k1', decode('{KEY1}', 'hex'), 'active')", "postgres")
    assert ok, err
    # A and B carry reference rows with fixed ids; only a superuser may choose a tenant id.
    for t, name in ((A, "tenant-a"), (B, "tenant-b")):
        admin(f"INSERT INTO platform.tenant (id, idempotency_key, display_name, jurisdiction, data_region) "
              f"VALUES ('{t}', 'seed-{name}-0001', '{name}', 'NG', 'ng-lagos-1')")
        move(t, "active", 1, "test setup")

    # ---- provisioning -------------------------------------------------------------------------------------------
    def provision_once():
        t = new_tenant("alpha")
        assert state(t) == "provisioning,1", state(t)
        assert plat(f"SELECT count(*) FROM platform.tenant_lifecycle_event WHERE tenant_id = '{t}' "
                    f"AND from_state IS NULL AND to_state = 'provisioning'") == ["1"]

    yield "TEST", "provisioning creates a tenant in state provisioning, version 1, with a creation event", provision_once

    def provision_idempotent():
        key = "idem-key-" + uuid.uuid4().hex[:8]
        sql = f"SELECT platform.provision_tenant('{key}', 'Idem', 'NG', 'ng-lagos-1')"
        first, second = plat(sql), plat(sql)
        assert first == second, (first, second)
        assert plat(f"SELECT count(*) FROM platform.tenant WHERE idempotency_key = '{key}'") == ["1"]

    yield "TEST", "repeating a provisioning request returns the same tenant and creates no duplicate", provision_idempotent

    def provision_conflict():
        key = "conflict-key-" + uuid.uuid4().hex[:8]
        plat(f"SELECT platform.provision_tenant('{key}', 'One', 'NG', 'ng-lagos-1')")
        refused(f"SELECT platform.provision_tenant('{key}', 'Two', 'NG', 'ng-lagos-1')",
                "tenant: idempotency key reused with different attributes", "mr_platform")
        refused(f"SELECT platform.provision_tenant('{key}', 'One', 'GB', 'ng-lagos-1')",
                "tenant: idempotency key reused with different attributes", "mr_platform")

    yield "TEST", "an idempotency key reused with different attributes is rejected, never merged", provision_conflict

    def provision_concurrent():
        key = "race-key-" + uuid.uuid4().hex[:8]
        sql = f"SELECT platform.provision_tenant('{key}', 'Race', 'NG', 'ng-lagos-1')"
        procs = [popen(sql) for _ in range(6)]
        results = [finish(p, sql) for p in procs]
        assert all(r[0] for r in results), [r[2] for r in results if not r[0]]
        assert len({r[1][0] for r in results}) == 1, results
        assert plat(f"SELECT count(*) FROM platform.tenant WHERE idempotency_key = '{key}'") == ["1"]

    yield "TEST", "six concurrent identical provisioning requests produce one tenant", provision_concurrent

    for label, args in (
            ("empty display name", "'k-empty-name-1', '  ', 'NG', 'ng-lagos-1'"),
            ("lower-case jurisdiction", "'k-juris-low-1', 'X', 'ng', 'ng-lagos-1'"),
            ("three-letter jurisdiction", "'k-juris-3-1', 'X', 'NGA', 'ng-lagos-1'"),
            ("malformed region", "'k-region-1', 'X', 'NG', 'EU West'"),
            ("short idempotency key", "'short', 'X', 'NG', 'ng-lagos-1'")):
        yield "TEST", f"provisioning rejects {label}", lambda args=args: refused(
            f"SELECT platform.provision_tenant({args})", "violates check constraint", "mr_platform")

    yield "TEST", "the platform role cannot create a tenant directly in state active", lambda: refused(
        "INSERT INTO platform.tenant (idempotency_key, display_name, jurisdiction, data_region, state) "
        "VALUES ('direct-key-0001', 'X', 'NG', 'ng-lagos-1', 'active')", "permission denied", "mr_platform")

    yield "TEST", "the runtime role cannot read the registry at all", lambda: refused(
        "SELECT * FROM platform.tenant", "permission denied", "mr_app")
    yield "TEST", "the runtime role cannot provision or transition", lambda: refused(
        "SELECT platform.provision_tenant('runtime-key-0001', 'X', 'NG', 'ng-lagos-1')", "permission denied", "mr_app")
    yield "TEST", "the dispatcher role cannot read the registry", lambda: refused(
        "SELECT * FROM platform.tenant", "permission denied", "mr_dispatcher")

    # ---- lifecycle ------------------------------------------------------------------------------------------------
    def happy_path():
        t = new_tenant("lifecycle")
        assert move(t, "active", 1, "go live") == ["2"]
        assert plat(f"SELECT activated_at IS NOT NULL FROM platform.tenant WHERE id = '{t}'") == ["t"]
        assert move(t, "suspended", 2, "non payment") == ["3"]
        assert move(t, "active", 3, "paid") == ["4"]
        assert move(t, "terminating", 4, "customer request") == ["5"]
        assert move(t, "terminated", 5, "export complete") == ["6"]
        events = plat(f"SELECT coalesce(from_state, '') || '>' || to_state || ':' || lifecycle_version || ':' || reason || ':' || actor "
                      f"FROM platform.tenant_lifecycle_event WHERE tenant_id = '{t}' ORDER BY seq")
        assert events == [">provisioning:1:provisioned:mr_platform",
                          "provisioning>active:2:go live:mr_platform", "active>suspended:3:non payment:mr_platform",
                          "suspended>active:4:paid:mr_platform", "active>terminating:5:customer request:mr_platform",
                          "terminating>terminated:6:export complete:mr_platform"], events

    yield "TEST", "a full lifecycle records every transition with version, reason and actor", happy_path

    def bad_transitions():
        t = new_tenant("bad")
        refused(f"SELECT platform.transition_tenant('{t}', 'suspended', 'x', 1)", "tenant: transition not allowed", "mr_platform")
        refused(f"SELECT platform.transition_tenant('{t}', 'terminated', 'x', 1)", "tenant: transition not allowed", "mr_platform")
        move(t, "active", 1)
        refused(f"SELECT platform.transition_tenant('{t}', 'provisioning', 'x', 2)", "tenant: transition not allowed", "mr_platform")
        refused(f"SELECT platform.transition_tenant('{t}', 'active', 'x', 2)", "tenant: transition not allowed", "mr_platform")
        move(t, "suspended", 2)
        refused(f"SELECT platform.transition_tenant('{t}', 'suspended', 'x', 3)", "tenant: transition not allowed", "mr_platform")
        move(t, "terminating", 3)
        move(t, "terminated", 4)
        refused(f"SELECT platform.transition_tenant('{t}', 'active', 'x', 5)", "tenant: transition not allowed", "mr_platform")
        assert state(t) == "terminated,5", state(t)

    yield "TEST", "transitions outside the allowed set are rejected, and terminated is final", bad_transitions

    def failed_provisioning():
        t = new_tenant("failed")
        move(t, "provisioning_failed", 1, "storage setup failed")
        refused(f"SELECT platform.transition_tenant('{t}', 'active', 'x', 2)", "tenant: transition not allowed", "mr_platform")
        move(t, "provisioning", 2, "retry")
        move(t, "active", 3)

    yield "TEST", "a failed provisioning cannot activate directly, only retry", failed_provisioning

    def direct_update_guards():
        t = new_tenant("direct")
        refused(f"UPDATE platform.tenant SET state = 'active' WHERE id = '{t}'",
                "tenant: version must increase by one", "mr_platform")
        refused(f"UPDATE platform.tenant SET state = 'active', lifecycle_version = lifecycle_version + 2 WHERE id = '{t}'",
                "tenant: version must increase by one", "mr_platform")
        refused(f"UPDATE platform.tenant SET state = 'active', lifecycle_version = lifecycle_version + 1 WHERE id = '{t}'",
                "tenant: reason required", "mr_platform")
        refused(f"BEGIN; SELECT set_config('platform.reason', '  ', true); "
                f"UPDATE platform.tenant SET state = 'active', lifecycle_version = lifecycle_version + 1 WHERE id = '{t}'; COMMIT",
                "tenant: reason required", "mr_platform")
        assert state(t) == "provisioning,1"

    yield "TEST", "direct updates cannot skip the version, the reason or the transition table", direct_update_guards

    def stale_version():
        t = new_tenant("stale")
        move(t, "active", 1)
        refused(f"SELECT platform.transition_tenant('{t}', 'suspended', 'x', 1)", "tenant: unknown or stale version", "mr_platform")
        refused(f"SELECT platform.transition_tenant('{uuid.uuid4()}', 'suspended', 'x', 1)",
                "tenant: unknown or stale version", "mr_platform")
        refused(f"SELECT platform.transition_tenant('{t}', 'suspended', '', 2)", "tenant: reason required", "mr_platform")

    yield "TEST", "a stale version, an unknown tenant or an empty reason is rejected", stale_version

    def race():
        t = new_tenant("race")
        move(t, "active", 1)
        first_sql = (f"BEGIN; SELECT platform.transition_tenant('{t}', 'suspended', 'first', 2); "
                     f"SELECT pg_sleep(1.5); COMMIT;")
        second_sql = f"SELECT platform.transition_tenant('{t}', 'terminating', 'second', 2)"
        p1 = popen(first_sql)
        out = {}
        worker = threading.Thread(target=lambda: out.update(first=finish(p1, first_sql)))
        worker.start()
        time.sleep(0.5)
        p2 = popen(second_sql)
        second = finish(p2, second_sql)
        worker.join()
        assert out["first"][0], out["first"][2]
        assert not second[0] and "tenant: unknown or stale version" in second[2], second
        assert state(t) == "suspended,3", state(t)
        assert plat(f"SELECT count(*) FROM platform.tenant_lifecycle_event WHERE tenant_id = '{t}'") == ["3"]

    yield "TEST", "two conflicting transitions from the same version: exactly one wins", race

    # ---- immutability and append-only -------------------------------------------------------------------------------
    def immutable_columns():
        t = new_tenant("immutable")
        for col, val in (("display_name", "'x'"), ("jurisdiction", "'GB'"), ("data_region", "'uk-london-1'"),
                         ("idempotency_key", "'another-key-1'"), ("id", f"'{uuid.uuid4()}'"),
                         ("created_at", "now()")):
            refused(f"UPDATE platform.tenant SET {col} = {val} WHERE id = '{t}'", "tenant: immutable column", "postgres")
        refused(f"UPDATE platform.tenant SET display_name = 'x' WHERE id = '{t}'", "permission denied", "mr_platform")

    yield "TEST", "identity, name, jurisdiction, region and creation time cannot change, even for a superuser", immutable_columns

    def never_deleted():
        t = new_tenant("undeletable")
        refused(f"DELETE FROM platform.tenant WHERE id = '{t}'", "tenant: rows are never deleted", "postgres")
        refused(f"DELETE FROM platform.tenant WHERE id = '{t}'", "permission denied", "mr_platform")
        refused("TRUNCATE platform.tenant", "permission denied", "mr_platform")

    yield "TEST", "tenant rows are never deleted: termination is a state", never_deleted

    def events_append_only():
        t = new_tenant("events")
        refused(f"UPDATE platform.tenant_lifecycle_event SET reason = 'edited' WHERE tenant_id = '{t}'",
                "tenant event: append only", "postgres")
        refused(f"DELETE FROM platform.tenant_lifecycle_event WHERE tenant_id = '{t}'",
                "tenant event: append only", "postgres")
        refused(f"UPDATE platform.tenant_lifecycle_event SET reason = 'edited' WHERE tenant_id = '{t}'",
                "permission denied", "mr_platform")

    yield "TEST", "lifecycle events cannot be edited or deleted", events_append_only

    yield "TEST", "the platform role cannot edit the transition table", lambda: refused(
        "INSERT INTO platform.tenant_transition VALUES ('terminated', 'active')", "permission denied", "mr_platform")

    # ---- tenant context honours the registry --------------------------------------------------------------------------
    yield "TEST", "an active tenant's token reads only its own rows", lambda: sees(
        with_token(mint(A), EMAILS), ["one@a.example"])
    yield "TEST", "another active tenant's token reads only its own rows", lambda: sees(
        with_token(mint(B), EMAILS), ["one@b.example"])

    yield "TEST", "a correctly signed token for an unregistered tenant is rejected", lambda: refused(
        with_token(mint(str(uuid.uuid4())), EMAILS), "tenant rejected: unknown")

    def bad_signature_before_registry():
        unknown = str(uuid.uuid4())
        refused(with_token(mint(unknown, key="00" * 32), EMAILS), "tenant token rejected: bad-signature")

    yield "TEST", "a forged token is refused on its signature, so an unsigned caller learns nothing about the registry", \
        bad_signature_before_registry

    for label, chain in (("provisioning", []), ("suspended", [("active", 1), ("suspended", 2)]),
                         ("terminating", [("active", 1), ("terminating", 2)]),
                         ("terminated", [("active", 1), ("terminating", 2), ("terminated", 3)]),
                         ("provisioning_failed", [("provisioning_failed", 1)])):
        def not_active(chain=chain, label=label):
            t = new_tenant("ctx-" + label)
            for to, version in chain:
                move(t, to, version)
            refused(with_token(mint(t), "SELECT 1 FROM app.customer LIMIT 1"), "tenant rejected: not-active")

        yield "TEST", f"a valid token for a {label} tenant is rejected", not_active

    def suspension_takes_effect_inside_token_life():
        t = new_tenant("suspend-live")
        move(t, "active", 1)
        token = mint(t)
        sees(with_token(token, "SELECT count(*) FROM app.customer"), ["0"])
        move(t, "suspended", 2, "incident")
        refused(with_token(token, "SELECT count(*) FROM app.customer"), "tenant rejected: not-active")
        move(t, "active", 3, "resolved")
        sees(with_token(token, "SELECT count(*) FROM app.customer"), ["0"])

    yield "TEST", "suspension rejects the same unexpired token on the next statement, reactivation restores it", \
        suspension_takes_effect_inside_token_life

    def suspended_cannot_write():
        t = new_tenant("suspend-write")
        move(t, "active", 1)
        token = mint(t)
        sees(with_token(token, f"INSERT INTO app.customer (tenant_id, id, email) VALUES ('{t}', gen_random_uuid(), 'a@x.example') "
                               f"RETURNING 1"), ["1"])
        move(t, "suspended", 2)
        refused(with_token(token, f"INSERT INTO app.customer (tenant_id, id, email) VALUES ('{t}', gen_random_uuid(), 'b@x.example')"),
                "tenant rejected: not-active")
        admin(f"DELETE FROM app.customer WHERE tenant_id = '{t}'")

    yield "TEST", "a suspended tenant cannot write", suspended_cannot_write

    yield "TEST", "tenant A still cannot read B's rows through a valid token", lambda: sees(with_token(
        mint(A), f"SELECT count(*) FROM app.customer WHERE tenant_id = '{B}'"), ["0"])

    # ---- membership -----------------------------------------------------------------------------------------------------
    P1, P2 = str(uuid.uuid4()), str(uuid.uuid4())

    def membership_basics():
        sees(with_token(mint(A), f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{A}', '{P1}') RETURNING status"),
             ["invited"])
        sees(with_token(mint(B), f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{B}', '{P1}') RETURNING status"),
             ["invited"])
        sees(with_token(mint(A), "SELECT principal_id FROM app.membership"), [P1])
        refused(with_token(mint(A), f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{B}', '{P2}')"),
                "row-level security policy")
        refused(with_token(mint(A), f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{A}', '{P1}')"),
                "duplicate key")

    yield "TEST", "one principal may belong to two tenants; each tenant sees only its own membership; duplicates and foreign inserts fail", \
        membership_basics

    yield "TEST", "a membership cannot reference a tenant that is not in the registry", lambda: refused(
        f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{uuid.uuid4()}', '{P2}')",
        "violates foreign key constraint", "postgres")

    def membership_lifecycle():
        p = str(uuid.uuid4())
        sql = lambda s: with_token(mint(A), s)
        sees(sql(f"INSERT INTO app.membership (tenant_id, principal_id) VALUES ('{A}', '{p}') RETURNING 1"), ["1"])
        for to in ("active", "suspended", "active"):
            sees(sql(f"UPDATE app.membership SET status = '{to}' WHERE principal_id = '{p}' RETURNING status"), [to])
        refused(sql(f"UPDATE app.membership SET status = 'invited' WHERE principal_id = '{p}'"), "membership: transition not allowed")
        refused(sql(f"UPDATE app.membership SET status = 'owner' WHERE principal_id = '{p}'"), "membership: transition not allowed")
        sees(sql(f"UPDATE app.membership SET status = 'revoked' WHERE principal_id = '{p}' RETURNING status"), ["revoked"])
        for to in ("active", "invited", "suspended", "revoked"):
            refused(sql(f"UPDATE app.membership SET status = '{to}' WHERE principal_id = '{p}'"), "membership: revoked is final")

    yield "TEST", "membership statuses follow an allowed set and revoked is final", membership_lifecycle

    def membership_immutable():
        for col, val in (("principal_id", f"'{uuid.uuid4()}'"), ("tenant_id", f"'{B}'")):
            refused(with_token(mint(A), f"UPDATE app.membership SET {col} = {val}"), "permission denied")
            refused(f"UPDATE app.membership SET {col} = {val}", "membership: immutable column", "postgres")

    yield "TEST", "a membership cannot be moved to another principal or tenant", membership_immutable

    # ---- catalogue on the migrated schema ----------------------------------------------------------------------------
    for name in CATALOGUE_CHECKS:
        yield "TEST", "migrated schema keeps: " + name, lambda name=name: sees(CATALOGUE[name], [], "postgres")

    yield "TEST", "migrated schema: no security definer function in the app schema", lambda: sees(
        CATALOGUE["no security definer function"], [], "postgres")

    yield "TEST", "migrated schema: security definer functions are exactly the two allow-listed verifiers", lambda: sees(
        "SELECT n.nspname || '.' || p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace "
        "WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1",
        ["app_verify.verify_active_tenant", "app_verify.verify_tenant"], "postgres")

    yield "TEST", "migrated schema: no runtime role has a privilege attribute, role membership or table ownership", lambda: sees(
        "SELECT rolname FROM pg_roles r WHERE rolname IN ('mr_app', 'mr_dispatcher', 'mr_platform', 'mr_verifier', 'mr_owner') "
        "AND (rolsuper OR rolcreaterole OR rolcreatedb OR rolbypassrls OR rolreplication "
        "OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid)) "
        "UNION ALL SELECT 'owns:' || c.relname FROM pg_class c JOIN pg_roles o ON o.oid = c.relowner "
        "WHERE o.rolname IN ('mr_app', 'mr_dispatcher', 'mr_platform')", [], "postgres")

    yield "TEST", "the platform role cannot read tenant data and has no row-security bypass", lambda: refused(
        "SELECT * FROM app.customer", "permission denied", "mr_platform")

    yield "TEST", "every app table's tenant_id references the registry, except the five reference tables", lambda: sees(
        "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace "
        "WHERE n.nspname = 'app' AND c.relkind IN ('r', 'p') AND NOT EXISTS ("
        "SELECT 1 FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'f' "
        "AND k.confrelid = 'platform.tenant'::regclass AND k.conkey = ARRAY["
        "(SELECT a.attnum FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id')]::int2[]) ORDER BY 1",
        REFERENCE_TABLES, "postgres")


def main():
    results = []
    with Cluster() as db:
        ok, _, err = db.session("CREATE DATABASE mr", "postgres", "postgres")
        assert ok, err
        for sql in ((HERE / "reference_schema.sql").read_text(encoding="utf-8"),
                    MIGRATION_001.read_text(encoding="utf-8"), MIGRATION_002.read_text(encoding="utf-8")):
            ok, _, err = db.session(sql, "postgres")
            assert ok, err
        for kind, name, check in tests(db):
            try:
                check()
                results.append((kind, name, True, ""))
            except AssertionError as failure:
                results.append((kind, name, False, str(failure).strip()))
    for kind, name, passed, why in results:
        print(f"{'PASS' if passed else 'FAIL'} {kind:6} {name}" + ("" if passed else f": {why}"))
    failed = sum(not r[2] for r in results)
    hazards = sum(r[0] == "HAZARD" for r in results)
    print(f"{len(results)} cases ({len(results) - hazards} tests, {hazards} hazards); {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
