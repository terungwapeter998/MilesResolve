"""Operator tooling against a database built only by the migration runner: the first tenant and administrator
(tools/db/bootstrap.py) and tenant-context signing-key rotation (tools/db/rotate_key.py).

Usage: python run_operator_tests.py     (needs PostgreSQL binaries and psql on PATH, and Node >= 22.18)
TEST cases must hold; HAZARD cases pass when a known limit of the guards is reproduced.
"""
import json
import os
import subprocess
import sys
import tempfile
import traceback
from pathlib import Path

from run_rls_tests import HERE, Cluster
from run_signed_context_tests import KEY1, KEY2, KEY_OTHER, mint, with_token

TOOLS = HERE.parents[2] / "tools" / "db"

ADMIN = {"tenant": {"key": "first-tenant-0001", "name": "Acme's Shop", "jurisdiction": "NG", "region": "ng-lagos-1"},
         "administrator": {"provider": "keycloak", "subject": "7d1c2b7e-subject-of-ada"}}


def changed(tenant=None, administrator=None):
    return {"tenant": {**ADMIN["tenant"], **(tenant or {})}, "administrator": {**ADMIN["administrator"], **(administrator or {})}}


class Database:
    def __init__(self, db, temp):
        self.db, self.temp = db, Path(temp)
        ok, _, err = db.session("CREATE DATABASE mr", "postgres", "postgres")
        assert ok, err
        self.env = {**os.environ, "PGHOST": "127.0.0.1", "PGPORT": str(db.port), "PGDATABASE": "mr", "PGUSER": "postgres"}
        done = self.tool("migrate.py")
        assert done.returncode == 0, done.stdout + done.stderr

    def tool(self, name, *args, user="postgres"):
        return subprocess.run([sys.executable, str(TOOLS / name), *args], env={**self.env, "PGUSER": user},
                              capture_output=True, text=True, encoding="utf-8", timeout=300)

    def admin(self, sql):
        ok, out, err = self.db.session(sql, "postgres")
        assert ok, err
        return out

    def bootstrap(self, spec, user="postgres"):
        file = self.temp / "bootstrap.json"
        file.write_text(spec if isinstance(spec, str) else json.dumps(spec), encoding="utf-8")
        return self.tool("bootstrap.py", str(file), user=user)

    def ids(self, done):
        assert done.returncode == 0, done.stdout + done.stderr
        return dict(line.split(": ", 1) for line in done.stdout.splitlines())

    def key_dir(self, kid, key):
        directory = Path(tempfile.mkdtemp(dir=self.temp))
        (directory / "token.kid").write_text(kid + "\n", encoding="utf-8")
        (directory / "token.key").write_text(key + "\n", encoding="utf-8")
        return str(directory)

    def counts(self):
        return self.admin("SELECT (SELECT count(*) FROM platform.tenant) || ',' || (SELECT count(*) FROM identity.principal) || ','"
                          " || (SELECT count(*) FROM identity.external_identity) || ',' || (SELECT count(*) FROM app.membership)"
                          " || ',' || (SELECT count(*) FROM app.role_assignment)")[0]


def bootstrap_tests(d):
    made = {}

    def refused(spec, needle, user="postgres"):
        before = d.counts()
        done = d.bootstrap(spec, user)
        assert done.returncode != 0, "accepted: " + done.stdout
        assert needle in done.stderr, done.stderr
        assert "Traceback" not in done.stderr, done.stderr
        assert d.counts() == before, f"something was written: {before} -> {d.counts()}"

    def creates():
        made.update(d.ids(d.bootstrap(ADMIN)))
        assert set(made) == {"tenant", "principal", "membership"}, made
        assert d.counts() == "1,1,1,1,1", d.counts()
        assert d.admin("SELECT state || ',' || display_name FROM platform.tenant") == ["active,Acme's Shop"]
        link = d.db.session("SELECT e.principal_id, e.state, p.state, p.kind FROM identity.external_identity e "
                            "JOIN identity.principal p ON p.id = e.principal_id WHERE e.provider = 'keycloak' "
                            "AND e.subject = '7d1c2b7e-subject-of-ada'", "mr_identity")
        assert link[1] == [f"{made['principal']}|active|active|human"], link

    yield "TEST", "one command creates an active tenant, a linked human principal and its administrator", creates

    def administers():
        ok, _, err = d.db.session(f"INSERT INTO app_private.tenant_keys (kid, secret, state) VALUES "
                                  f"('k1', decode('{KEY1}', 'hex'), 'active')", "postgres")
        assert ok, err
        token = mint(made["tenant"], sub=made["principal"], mfa=True)
        ok, out, err = d.db.session(with_token(token, "SELECT app.decide('role.assign'); SELECT app.decide('membership.invite')"), "mr_app")
        assert ok and out == ["ALLOW", "ALLOW"], (out, err)

    yield "TEST", "the new administrator is allowed to invite and to assign roles through the runtime role", administers

    def leaves_a_trace():
        rows = d.admin("SELECT table_name || ',' || operation || ',' || coalesce(detail, '') FROM identity.admin_change ORDER BY id")
        assert rows == ["app.membership,INSERT,active", "app.role_assignment,INSERT,tenant_admin:active"], rows
        assert d.admin("SELECT count(*) FROM platform.tenant_lifecycle_event") == ["2"]
        assert d.admin("SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgenabled <> 'O'") == ["0"]

    yield "TEST", "the owner-level changes are in the admin change log and every trigger is still enabled", leaves_a_trace

    def repeats():
        assert d.ids(d.bootstrap(ADMIN)) == made
        assert d.counts() == "1,1,1,1,1", d.counts()

    yield "TEST", "running it again changes nothing and returns the same ids", repeats

    yield "TEST", "it does not add a second administrator to a tenant that has one", lambda: refused(
        changed(administrator={"subject": "somebody-else"}), "already has an administrator")
    yield "TEST", "the same tenant key with another name is refused", lambda: refused(
        changed(tenant={"name": "Other"}), "idempotency key reused")

    def second_tenant():
        other = d.ids(d.bootstrap(changed(tenant={"key": "second-tenant-0001", "name": "Second"})))
        assert other["principal"] == made["principal"] and other["tenant"] != made["tenant"], other
        assert d.counts() == "2,1,1,2,2", d.counts()

    yield "TEST", "a person already linked is reused as the first administrator of another tenant", second_tenant

    def suspended():
        d.admin("SELECT platform.transition_tenant(id, 'suspended', 'test', lifecycle_version) FROM platform.tenant "
                "WHERE idempotency_key = 'second-tenant-0001'")
        refused(changed(tenant={"key": "second-tenant-0001", "name": "Second"}), "tenant is suspended")

    yield "TEST", "a suspended tenant is not touched", suspended

    def disabled():
        d.admin("INSERT INTO identity.principal (id, kind, state) VALUES ('11111111-1111-1111-1111-111111111111', 'human', 'active');"
                "INSERT INTO identity.external_identity (principal_id, provider, subject) VALUES "
                "('11111111-1111-1111-1111-111111111111', 'keycloak', 'left-the-company'), "
                "('11111111-1111-1111-1111-111111111111', 'keycloak', 'unlinked-one');"
                "UPDATE identity.external_identity SET state = 'unlinked' WHERE subject = 'unlinked-one';")
        spec = lambda subject: changed(tenant={"key": "third-tenant-0001"}, administrator={"subject": subject})
        refused(spec("unlinked-one"), "unlinked")
        d.admin("UPDATE identity.principal SET state = 'disabled' WHERE id = '11111111-1111-1111-1111-111111111111'")
        refused(spec("left-the-company"), "disabled")

    yield "TEST", "a disabled person or an unlinked identity is refused, and no tenant is left behind", disabled

    def bad_input():
        refused("not json", "not a JSON object")
        refused({"tenant": ADMIN["tenant"]}, "administrator")
        refused(changed(administrator={"subject": ""}), "subject")
        refused(changed(tenant={"jurisdiction": "Nigeria"}), "violates check constraint")

    yield "TEST", "incomplete or invalid input writes nothing", bad_input

    yield "TEST", "it refuses to run as a role that cannot do all of it", lambda: refused(
        changed(tenant={"key": "fourth-tenant-0001"}), "superuser", user="mr_platform")

    def owner_cannot():
        ok, _, err = d.db.session(
            f"SET ROLE mr_owner; INSERT INTO app.membership (tenant_id, principal_id, status) "
            f"VALUES ('{made['tenant']}', '11111111-1111-1111-1111-111111111111', 'active')", "postgres")
        assert not ok and "row-level security" in err, err

    yield "HAZARD", "the owner role cannot create the first membership (forced row security), so a superuser is needed", owner_cannot


def rotation_tests(d):
    tenant = "cccccccc-0000-0000-0000-000000000000"
    d.admin("DELETE FROM app_private.tenant_keys")
    d.admin(f"INSERT INTO platform.tenant (id, idempotency_key, display_name, jurisdiction, data_region) "
            f"VALUES ('{tenant}', 'rotation-tenant-0001', 'r', 'NG', 'ng-lagos-1');"
            f"SELECT platform.transition_tenant('{tenant}', 'active', 'test', 1)")
    old, new = d.key_dir("k1", KEY1), d.key_dir("k2", KEY2)
    secrets_ = (KEY1, KEY2, KEY_OTHER)

    def states():
        return d.admin("SELECT kid || '=' || state FROM app_private.tenant_keys ORDER BY kid")

    def works(kid, key):
        ok, out, err = d.db.session(with_token(mint(tenant, kid=kid, key=key), "SELECT app.current_tenant()"), "mr_app")
        if ok:
            assert out == [tenant], out
        else:
            assert "unknown-kid" in err or "bad-signature" in err, err
        return ok

    def key(*args, ok=True, needle=""):
        done = d.tool("rotate_key.py", *args)
        output = done.stdout + done.stderr
        assert (done.returncode == 0) == ok, output
        assert needle in output and "Traceback" not in output, output
        assert not any(s in output for s in secrets_), "key printed"
        return done.stdout

    done = d.tool("provision.py", old)
    assert done.returncode == 0, done.stderr

    def add():
        key("add", new)
        assert states() == ["k1=verify-only", "k2=active"], states()
        assert works("k1", KEY1) and works("k2", KEY2)

    yield "TEST", "adding a key makes it active and keeps the old one verifying (overlap)", add

    def add_again():
        key("add", new)
        assert states() == ["k1=verify-only", "k2=active"], states()

    yield "TEST", "adding the same key again changes nothing", add_again

    def reuse():
        key("add", d.key_dir("k2", KEY_OTHER), ok=False, needle="already used")
        key("add", old, ok=False, needle="already used")
        key("add", d.key_dir("k3", "zz"), ok=False, needle="64 hex")
        assert states() == ["k1=verify-only", "k2=active"] and works("k2", KEY2), states()

    yield "TEST", "a key id is never reused or overwritten, and a malformed key is refused", reuse

    def provision_after():
        done = d.tool("provision.py", old)
        assert done.returncode == 0, done.stderr
        assert states() == ["k1=verify-only", "k2=active"], states()

    yield "TEST", "running provisioning again with the old files does not reactivate the old key", provision_after

    def too_early():
        key("retire", "k1", ok=False, needle="overlap")
        assert works("k1", KEY1)

    yield "TEST", "the old key cannot be retired before the overlap has passed", too_early

    def guards():
        key("retire", "k2", ok=False, needle="active")
        key("retire", "k2", "--compromised", ok=False, needle="active")
        key("retire", "nope", ok=False, needle="no such key")
        assert works("k2", KEY2)

    yield "TEST", "the active key and unknown keys cannot be retired", guards

    def status():
        out = key("status")
        assert "k1 verify-only" in out and "k2 active" in out, out

    yield "TEST", "status lists key ids and states, never secrets", status

    def retire():
        d.admin("UPDATE app_private.tenant_keys SET created_at = now() - interval '3 minutes' WHERE kid = 'k2'")
        key("retire", "k1")
        key("retire", "k1")  # repeating it is harmless
        assert states() == ["k1=retired", "k2=active"], states()
        assert not works("k1", KEY1) and works("k2", KEY2)
        key("add", old, ok=False, needle="already used")

    yield "TEST", "after the overlap the old key is retired: its tokens are refused and it cannot come back", retire

    def compromised():
        key("add", d.key_dir("k3", KEY_OTHER))
        assert works("k2", KEY2)
        key("retire", "k2", "--compromised")
        assert not works("k2", KEY2) and works("k3", KEY_OTHER)

    yield "TEST", "a compromised key can be retired at once, after a replacement is added", compromised

    def not_logged():
        ok, _, err = d.db.session("ALTER SYSTEM SET log_statement = 'all'; SELECT pg_reload_conf()", "postgres", "postgres")
        assert ok, err
        fresh = os.urandom(32).hex()
        secrets_more = d.key_dir("k4", fresh)
        key("add", secrets_more)
        log = (d.db.dir / "server.log").read_text(encoding="utf-8", errors="replace")
        assert fresh not in log, "the key reached the server log"

    yield "TEST", "the new key does not reach the server log, even with statement logging on", not_logged

    def first_key_not_logged():
        first = os.urandom(32).hex()
        done = d.tool("provision.py", d.key_dir("k5", first))
        assert done.returncode == 0, done.stderr
        log = (d.db.dir / "server.log").read_text(encoding="utf-8", errors="replace")
        assert first not in log, "the first key reached the server log"

    yield "TEST", "provisioning does not write the signing key to the server log either", first_key_not_logged


def main():
    results = []
    with Cluster() as db, tempfile.TemporaryDirectory() as temp:
        database = Database(db, temp)
        for group in (bootstrap_tests, rotation_tests):
            try:
                for kind, name, check in group(database):
                    try:
                        check()
                        results.append(f"PASS {kind} {name}")
                    except Exception as error:  # noqa: BLE001 - every failure is reported
                        results.append(f"FAIL {kind} {name}: {str(error)[:300] or traceback.format_exc()[-300:]}")
            except Exception:  # noqa: BLE001
                results.append(f"FAIL {group.__name__} did not finish: {traceback.format_exc()[-600:]}")
    failed = [r for r in results if r.startswith("FAIL")]
    print("\n".join(results))
    print(f"{len(results)} cases; {len(failed)} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
