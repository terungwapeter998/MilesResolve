"""Adversarial tests of the tenant isolation design against a real, throwaway PostgreSQL cluster.

Usage: python run_rls_tests.py
Needs the PostgreSQL server binaries (PG_BIN, PATH or a standard install location).
TEST cases must hold. HAZARD cases show a way isolation is lost, so the design can guard it;
they pass when the hazard is reproduced.
"""
import glob
import os
import shutil
import socket
import subprocess
import sys
import tempfile
from pathlib import Path

A = "aaaaaaaa-0000-0000-0000-000000000000"
B = "bbbbbbbb-0000-0000-0000-000000000000"
B_CUSTOMER = "b0000000-0000-0000-0000-000000000001"
HERE = Path(__file__).parent


def pg_bin():
    found = os.environ.get("PG_BIN") or shutil.which("initdb")
    if found:
        p = Path(found)
        return p if p.is_dir() else p.parent
    for pattern in ("C:/Program Files/PostgreSQL/*/bin", "/usr/lib/postgresql/*/bin"):
        dirs = sorted(glob.glob(pattern), key=lambda d: int(Path(d).parent.name))
        if dirs:
            return Path(dirs[-1])
    sys.exit("PostgreSQL server binaries not found; set PG_BIN")


class Cluster:
    def __enter__(self):
        self.bin = pg_bin()
        self.dir = Path(tempfile.mkdtemp(prefix="mr-rls-"))
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            self.port = s.getsockname()[1]
        data = self.dir / "data"
        self.run("initdb", "-D", str(data), "-U", "postgres", "-A", "trust", "-E", "UTF8", "--no-locale")
        options = f"-p {self.port} -c listen_addresses=127.0.0.1"
        if os.name != "nt":
            options += f" -k {self.dir}"
        self.run("pg_ctl", "-D", str(data), "-l", str(self.dir / "server.log"), "-o", options, "-w", "start")
        return self

    def __exit__(self, *_):
        subprocess.run([str(self.bin / "pg_ctl"), "-D", str(self.dir / "data"), "-m", "immediate", "-w", "stop"],
                       stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        shutil.rmtree(self.dir, ignore_errors=True)

    def run(self, tool, *args):
        # Output goes to DEVNULL: on Windows a captured pipe is inherited by the server and never closes.
        subprocess.run([str(self.bin / tool), *args], check=True, stdout=subprocess.DEVNULL)

    def session(self, sql, user="mr_app", db="mr"):
        """Run statements on one connection. Returns (ok, output lines, error text)."""
        done = subprocess.run(
            [str(self.bin / "psql"), "-h", "127.0.0.1", "-p", str(self.port), "-U", user, "-d", db,
             "-X", "-q", "-t", "-A", "-v", "ON_ERROR_STOP=1"],
            input=sql, capture_output=True, text=True, encoding="utf-8")
        return done.returncode == 0, [x for x in done.stdout.splitlines() if x], done.stderr


def as_tenant(tenant, sql):
    return f"BEGIN; SET LOCAL app.tenant_id = '{tenant}'; {sql}; COMMIT;"


CATALOGUE = {
    "rls enabled, forced and with a policy on every tenant table": """
        SELECT c.relname FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
        WHERE n.nspname = 'app' AND c.relkind IN ('r', 'p')
          AND (NOT c.relrowsecurity OR NOT c.relforcerowsecurity
               OR NOT EXISTS (SELECT 1 FROM pg_policy p WHERE p.polrelid = c.oid))""",
    "every unique index includes tenant_id": """
        SELECT i.indexrelid::regclass FROM pg_index i
        JOIN pg_class c ON c.oid = i.indrelid JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'app' AND i.indisunique AND NOT EXISTS (
          SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id'
            AND a.attnum = ANY (i.indkey::int2[]))""",
    "every foreign key includes tenant_id": """
        SELECT k.conname FROM pg_constraint k JOIN pg_namespace n ON n.oid = k.connamespace
        WHERE n.nspname = 'app' AND k.contype = 'f' AND NOT EXISTS (
          SELECT 1 FROM pg_attribute a WHERE a.attrelid = k.conrelid AND a.attname = 'tenant_id'
            AND a.attnum = ANY (k.conkey))""",
    "no view without security_invoker, no materialized view": """
        SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'app' AND (c.relkind = 'm' OR (c.relkind = 'v'
          AND NOT coalesce(c.reloptions, '{}') @> ARRAY['security_invoker=true']))""",
    "every table has tenant_id": """
        SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'app' AND c.relkind IN ('r', 'p') AND NOT EXISTS (
          SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)""",
    "every policy is exactly the tenant predicate, except the dispatcher on the outbox": """
        SELECT tablename || '.' || policyname FROM pg_policies
        WHERE schemaname = 'app' AND NOT (roles = '{mr_dispatcher}' AND tablename = 'outbox')
          AND (coalesce(qual, with_check) <> '(tenant_id = app.current_tenant())'
               OR coalesce(with_check, qual) <> '(tenant_id = app.current_tenant())')""",
    "runtime roles hold no privilege attribute and no role membership": """
        SELECT rolname FROM pg_roles r WHERE rolname IN ('mr_owner', 'mr_app', 'mr_dispatcher')
          AND (rolsuper OR rolbypassrls OR rolcreaterole
               OR EXISTS (SELECT 1 FROM pg_auth_members m WHERE m.member = r.oid))""",
    "no security definer function": """
        SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'app' AND p.prosecdef""",
}


# Rules for the fully migrated schema. The exact lists above hold for the first migrations only; later modules add keys to
# platform catalogues, narrower policies and guard functions, so what is checked there is the property, not the inventory.
# Each query must return nothing except what is named.
FULL_SCHEMA = {
    "every request-role policy names the current tenant": ("""
        SELECT tablename || '.' || policyname FROM pg_policies
        WHERE schemaname = 'app' AND roles && '{mr_app,mr_ingress,mr_content,public}'::name[]
          AND NOT (coalesce(qual, 'current_tenant') LIKE '%current_tenant%'
                   AND coalesce(with_check, 'current_tenant') LIKE '%current_tenant%')
        ORDER BY 1""",
        # before a workspace is known, the front door looks up which one an address or chat belongs to
        ["chat_route.ingress_route", "inbound_connection.ingress_route", "integration_installation.ingress_route"]),
    "a foreign key without tenant_id points at a platform catalogue": ("""
        SELECT DISTINCT k.confrelid::regclass::text FROM pg_constraint k JOIN pg_namespace n ON n.oid = k.connamespace
        JOIN pg_class f ON f.oid = k.confrelid
        WHERE n.nspname = 'app' AND k.contype = 'f' AND NOT EXISTS (SELECT 1 FROM pg_attribute a
              WHERE a.attrelid = k.conrelid AND a.attname = 'tenant_id' AND a.attnum = ANY (k.conkey))
          AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = f.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped)""",
        []),
    "every security definer function pins its search_path": ("""
        SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema')
          AND NOT coalesce(array_to_string(p.proconfig, ',') LIKE '%search_path=%', false)""", []),
    "no security definer function but a trigger is executable by everyone": ("""
        SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema') AND p.prorettype <> 'trigger'::regtype
          AND EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) x
                      WHERE x.grantee = 0 AND x.privilege_type = 'EXECUTE')""", []),
}


def tests(db):
    q = db.session

    def sees(sql, expected, user="mr_app"):
        ok, out, err = q(sql, user)
        assert ok, err
        assert out == expected, f"expected {expected}, got {out}"

    def refused(sql, needle, user="mr_app"):
        ok, out, err = q(sql, user)
        assert not ok, f"statement succeeded: {out}"
        assert needle in err, err

    def admin(sql):
        ok, out, err = q(sql, "postgres")
        assert ok, err
        return out

    emails = "SELECT email FROM app.customer ORDER BY email"
    both = ["one@a.example", "one@b.example"]

    yield "TEST", "no tenant context returns nothing", lambda: sees(emails, [])
    yield "TEST", "ended transaction context reads as empty and returns nothing", lambda: sees(
        as_tenant(A, "SELECT 1") + f" SELECT current_setting('app.tenant_id') = ''; {emails};", ["1", "t"])
    yield "TEST", "malformed tenant context is an error, not data", lambda: refused(
        as_tenant("not-a-uuid", emails), "invalid input syntax")
    yield "TEST", "tenant A reads only its own rows", lambda: sees(as_tenant(A, emails), ["one@a.example"])
    yield "TEST", "A cannot read B's row by identifier", lambda: sees(
        as_tenant(A, f"SELECT email FROM app.customer WHERE id = '{B_CUSTOMER}'"), [])
    yield "TEST", "A cannot update or delete B's rows", lambda: sees(as_tenant(A,
        f"UPDATE app.customer SET email = 'x' WHERE tenant_id = '{B}' RETURNING 1; "
        f"DELETE FROM app.customer WHERE tenant_id = '{B}' RETURNING 1"), [])
    yield "TEST", "A cannot insert a row for B", lambda: refused(as_tenant(A,
        f"INSERT INTO app.customer VALUES ('{B}', gen_random_uuid(), 'z@b.example')"), "row-level security")
    yield "TEST", "A cannot move its row into B", lambda: refused(as_tenant(A,
        f"UPDATE app.customer SET tenant_id = '{B}'"), "row-level security")
    yield "TEST", "A's case cannot reference B's customer", lambda: refused(as_tenant(A,
        f"INSERT INTO app.demo_case VALUES ('{A}', gen_random_uuid(), '{B_CUSTOMER}')"), "foreign key")
    yield "TEST", "same value in two tenants does not collide", lambda: sees(as_tenant(A,
        f"INSERT INTO app.customer VALUES ('{A}', gen_random_uuid(), 'one@b.example') RETURNING 'ok'; ROLLBACK"),
        ["ok"])
    yield "TEST", "context does not survive commit on a reused connection", lambda: sees(
        as_tenant(A, "SELECT 1") + f" BEGIN; {emails}; COMMIT;", ["1"])
    yield "TEST", "context does not survive rollback on a reused connection", lambda: sees(
        f"BEGIN; SET LOCAL app.tenant_id = '{A}'; ROLLBACK; {emails};", [])
    yield "TEST", "rolled back savepoint restores the previous tenant", lambda: sees(as_tenant(A,
        f"SAVEPOINT s; SET LOCAL app.tenant_id = '{B}'; ROLLBACK TO SAVEPOINT s; {emails}"), ["one@a.example"])
    yield "TEST", "prepared statement follows the current tenant", lambda: sees(
        f"SET plan_cache_mode = force_generic_plan; PREPARE p AS {emails}; "
        + as_tenant(A, "EXECUTE p") + as_tenant(B, "EXECUTE p"), both)
    yield "TEST", "COPY respects row security", lambda: sees(
        as_tenant(A, "COPY (SELECT email FROM app.customer) TO STDOUT"), ["one@a.example"])
    yield "TEST", "application role cannot truncate", lambda: refused("TRUNCATE app.customer CASCADE",
                                                                     "permission denied")
    yield "TEST", "application role cannot disable row security", lambda: refused(
        "ALTER TABLE app.customer DISABLE ROW LEVEL SECURITY", "must be owner")
    yield "TEST", "application role cannot assume the owner role", lambda: refused("SET ROLE mr_owner",
                                                                                  "permission denied")
    yield "TEST", "row_security=off errors instead of bypassing", lambda: refused(
        "SET row_security = off; " + as_tenant(A, emails), "row-level security")
    yield "TEST", "ledger rows cannot be updated", lambda: refused(as_tenant(A,
        "UPDATE app.ledger SET entry = 'changed'"), "permission denied")
    yield "TEST", "ledger rows cannot be deleted", lambda: refused(as_tenant(A, "DELETE FROM app.ledger"),
                                                                  "permission denied")
    yield "TEST", "dispatcher sees envelopes of all tenants", lambda: sees(
        "SELECT count(*) FROM (SELECT tenant_id, id FROM app.outbox) x", ["2"], "mr_dispatcher")
    yield "TEST", "dispatcher cannot read payload references", lambda: refused(
        "SELECT payload_ref FROM app.outbox", "permission denied", "mr_dispatcher")
    yield "TEST", "dispatcher cannot read business tables", lambda: refused(emails, "permission denied",
                                                                           "mr_dispatcher")

    def one_open_intent():
        insert = (f"INSERT INTO app.business_intent (tenant_id, id, resource, action) "
                  f"VALUES ('{A}', gen_random_uuid(), 'order-1', 'refund')")
        refused(as_tenant(A, f"{insert}; {insert}"), "one_open_intent")

    yield "TEST", "only one open intent per resource and action", one_open_intent

    for name, sql in CATALOGUE.items():
        yield "TEST", "catalogue: " + name, lambda sql=sql: sees(sql, [], "postgres")

    def switches_itself():
        sees(as_tenant(A, f"SET LOCAL app.tenant_id = '{B}'; {emails}"), ["one@b.example"])

    yield "HAZARD", "application role can choose any tenant (SQL injection would too)", switches_itself

    def session_set_leaks():
        sees(f"SET app.tenant_id = '{A}'; BEGIN; {emails}; COMMIT;", ["one@a.example"])

    yield "HAZARD", "session-level SET leaks into the next transaction", session_set_leaks
    yield "HAZARD", "superuser reads every tenant", lambda: sees(emails, both, "postgres")

    def owner_without_force():
        admin("ALTER TABLE app.customer NO FORCE ROW LEVEL SECURITY")
        try:
            assert admin(f"SET ROLE mr_owner; {emails}") == both
        finally:
            admin("ALTER TABLE app.customer FORCE ROW LEVEL SECURITY")
        assert admin(f"SET ROLE mr_owner; {emails}") == []

    yield "HAZARD", "table owner bypasses row security unless forced", owner_without_force

    def disabled_leaks():
        admin("ALTER TABLE app.customer DISABLE ROW LEVEL SECURITY")
        try:
            sees(as_tenant(A, emails), both)
            assert admin(CATALOGUE["rls enabled, forced and with a policy on every tenant table"]) == ["customer"]
        finally:
            admin("ALTER TABLE app.customer ENABLE ROW LEVEL SECURITY")

    yield "HAZARD", "negative control: without row security the leak appears and the catalogue check fails", disabled_leaks

    def leaky_object(create, read, drop, check):
        def run():
            admin(create)
            try:
                sees(as_tenant(A, read), both)
                assert admin(CATALOGUE[check]), "catalogue check did not flag the object"
            finally:
                admin(drop)
        return run

    view_check = "no view without security_invoker, no materialized view"
    yield "HAZARD", "view owned by a privileged role bypasses row security", leaky_object(
        "CREATE VIEW app.v AS SELECT email FROM app.customer; GRANT SELECT ON app.v TO mr_app",
        "SELECT email FROM app.v ORDER BY 1", "DROP VIEW app.v", view_check)
    yield "HAZARD", "materialized view ignores row security", leaky_object(
        "CREATE MATERIALIZED VIEW app.m AS SELECT email FROM app.customer; GRANT SELECT ON app.m TO mr_app",
        "SELECT email FROM app.m ORDER BY 1", "DROP MATERIALIZED VIEW app.m", view_check)
    yield "HAZARD", "security definer function bypasses row security", leaky_object(
        "CREATE FUNCTION app.f() RETURNS SETOF text LANGUAGE sql SECURITY DEFINER "
        "AS 'SELECT email FROM app.customer ORDER BY 1'", "SELECT app.f()", "DROP FUNCTION app.f()",
        "no security definer function")

    def invoker_view_is_safe():
        admin("CREATE VIEW app.v WITH (security_invoker=true) AS SELECT email FROM app.customer; "
              "GRANT SELECT ON app.v TO mr_app")
        try:
            sees(as_tenant(A, "SELECT email FROM app.v"), ["one@a.example"])
        finally:
            admin("DROP VIEW app.v")

    yield "TEST", "security_invoker view respects row security", invoker_view_is_safe

    def flagged(create, drop, check):
        def run():
            admin(create)
            try:
                assert admin(CATALOGUE[check]), "catalogue check did not flag it"
            finally:
                admin(drop)
        return run

    yield "HAZARD", "table without tenant_id is flagged", flagged(
        "CREATE TABLE app.stray (id int)", "DROP TABLE app.stray", "every table has tenant_id")
    yield "HAZARD", "permissive policy is flagged", flagged(
        "CREATE POLICY wide ON app.customer TO mr_app USING (true)", "DROP POLICY wide ON app.customer",
        "every policy is exactly the tenant predicate, except the dispatcher on the outbox")
    yield "HAZARD", "runtime role granted the owner role is flagged", flagged(
        "GRANT mr_owner TO mr_app", "REVOKE mr_owner FROM mr_app",
        "runtime roles hold no privilege attribute and no role membership")

    def unique_oracle():
        admin("CREATE UNIQUE INDEX bad_unique ON app.customer (email)")
        try:
            refused(as_tenant(A, f"INSERT INTO app.customer VALUES ('{A}', gen_random_uuid(), 'one@b.example')"),
                    "bad_unique")
            assert admin(CATALOGUE["every unique index includes tenant_id"])
        finally:
            admin("DROP INDEX app.bad_unique")

    yield "HAZARD", "unique index without tenant_id reveals another tenant's value", unique_oracle

    def fk_crosses():
        admin("CREATE UNIQUE INDEX bad_id ON app.customer (id); "
              "CREATE TABLE app.note (tenant_id uuid, customer_id uuid REFERENCES app.customer (id)); "
              "GRANT INSERT ON app.note TO mr_app")
        try:
            sees(as_tenant(A, f"INSERT INTO app.note VALUES ('{A}', '{B_CUSTOMER}') RETURNING 'linked'"), ["linked"])
            assert admin(CATALOGUE["every foreign key includes tenant_id"])
        finally:
            admin("DROP TABLE app.note; DROP INDEX app.bad_id")

    yield "HAZARD", "foreign key without tenant_id links to another tenant's row", fk_crosses


def main():
    results = []
    with Cluster() as db:
        ok, _, err = db.session("CREATE DATABASE mr", "postgres", "postgres")
        assert ok, err
        ok, out, err = db.session((HERE / "reference_schema.sql").read_text(encoding="utf-8"), "postgres")
        assert ok, err
        ok, version, _ = db.session("SHOW server_version", "postgres")
        print(f"PostgreSQL {version[0]} on {sys.platform}")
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
