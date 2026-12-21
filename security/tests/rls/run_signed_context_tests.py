"""ADR-030 database-side tests: signed tenant context verified inside PostgreSQL (experiment E-1).

Usage: python run_signed_context_tests.py     (needs PostgreSQL binaries and Node >= 22.18)
Loads the reference schema, then the migration under libs/tenant-context/sql, then attacks it.
Tokens are minted by the real TypeScript library (mint_token.mjs). TEST cases must hold; HAZARD cases
pass when a known weakness is reproduced so the design can guard it.
"""
import base64
import hashlib
import hmac
import json
import os
import subprocess
import sys
import time

from run_rls_tests import A, B, CATALOGUE, HERE, Cluster

MIGRATION = HERE.parents[2] / "libs" / "tenant-context" / "sql" / "001_signed_tenant_context.sql"
KEY1, KEY2, KEY_OTHER = (os.urandom(32).hex() for _ in range(3))
EMAILS = "SELECT email FROM app.customer ORDER BY email"
CATALOGUE_CHECKS = [n for n in CATALOGUE if n != "no security definer function"]


def mint(tenant, kid="k1", key=KEY1, offset=0, ttl=None, sub=None, mfa=False):
    args = ["node", str(HERE / "mint_token.mjs"), tenant, kid, key, str(int(time.time()) + offset),
            str(ttl) if ttl else "-", sub or "-", "mfa" if mfa else "-"]
    while args[-1] == "-":
        args.pop()
    done = subprocess.run(args, capture_output=True, text=True)
    assert done.returncode == 0, done.stderr
    return done.stdout


def craft(claims, key=KEY1):
    """A correctly signed token with arbitrary claims (what only a key holder could make)."""
    payload = base64.urlsafe_b64encode(json.dumps(claims).encode()).rstrip(b"=").decode()
    sig = hmac.new(bytes.fromhex(key), payload.encode(), hashlib.sha256).digest()
    return payload + "." + base64.urlsafe_b64encode(sig).rstrip(b"=").decode()


def with_token(token, sql):
    return f"BEGIN; SET LOCAL app.tenant_token = '{token}'; {sql}; COMMIT;"


def tests(db):
    q = db.session

    def admin(sql):
        ok, out, err = q(sql, "postgres")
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
        for secret in (KEY1, KEY2, KEY_OTHER):
            assert secret not in err and base64.b64encode(bytes.fromhex(secret)).decode() not in err, "key leaked"

    ok, _, err = q(f"INSERT INTO app_private.tenant_keys (kid, secret, state) VALUES "
                   f"('k1', decode('{KEY1}', 'hex'), 'active')", "postgres")
    assert ok, err

    yield "TEST", "tenant A token reads only A's rows", lambda: sees(with_token(mint(A), EMAILS), ["one@a.example"])
    yield "TEST", "tenant B token reads only B's rows", lambda: sees(with_token(mint(B), EMAILS), ["one@b.example"])
    yield "TEST", "no token is an error, never an empty result", lambda: refused(EMAILS, "tenant token rejected: missing")
    yield "TEST", "empty token is an error", lambda: refused(with_token("", EMAILS), "tenant token rejected: missing")
    def swapped_tid():
        good = mint(A)
        payload = json.loads(base64.urlsafe_b64decode(good.split(".")[0] + "=="))
        payload["tid"] = B
        forged = base64.urlsafe_b64encode(json.dumps(payload).encode()).rstrip(b"=").decode() + "." + good.split(".")[1]
        refused(with_token(forged, EMAILS), "tenant token rejected: bad-signature")

    yield "TEST", "A's token edited to name tenant B is rejected", swapped_tid
    yield "TEST", "token signed with another key is rejected", lambda: refused(
        with_token(mint(A, key=KEY_OTHER), EMAILS), "tenant token rejected: bad-signature")
    yield "TEST", "expired token is rejected", lambda: refused(
        with_token(mint(A, offset=-120), EMAILS), "tenant token rejected: expired")
    yield "TEST", "token issued in the future is rejected", lambda: refused(
        with_token(mint(A, offset=300), EMAILS), "tenant token rejected: not-yet-valid")
    yield "TEST", "unknown kid is rejected", lambda: refused(
        with_token(mint(A, kid="k9"), EMAILS), "tenant token rejected: unknown-kid")
    now = int(time.time())
    yield "TEST", "correctly signed token for another audience is rejected", lambda: refused(
        with_token(craft({"tid": A, "kid": "k1", "iat": now, "exp": now + 30, "jti": "x", "aud": "other"}), EMAILS),
        "tenant token rejected: bad-audience")
    yield "TEST", "correctly signed token with a non-uuid tenant is rejected", lambda: refused(
        with_token(craft({"tid": "x", "kid": "k1", "iat": now, "exp": now + 30, "jti": "x", "aud": "mr-db"}), EMAILS),
        "tenant token rejected: malformed")
    for junk in ("a.b.c", "notatoken", "....", "%%%.%%%", "e30.e30"):
        yield "TEST", f"malformed token {junk!r} is rejected", lambda junk=junk: refused(
            with_token(junk, EMAILS), "tenant token rejected")
    yield "TEST", "plain app.tenant_id setting no longer selects a tenant", lambda: refused(
        f"BEGIN; SET LOCAL app.tenant_id = '{B}'; {EMAILS}; COMMIT", "tenant token rejected: missing")
    yield "TEST", "A's valid token plus app.tenant_id for B still sees only A", lambda: sees(
        with_token(mint(A), f"SET LOCAL app.tenant_id = '{B}'; {EMAILS}"), ["one@a.example"])
    yield "TEST", "A's token cannot insert a row for B", lambda: refused(with_token(mint(A),
        f"INSERT INTO app.customer VALUES ('{B}', gen_random_uuid(), 'z@b.example')"), "row-level security")
    yield "TEST", "token set in a committed transaction is gone in the next", lambda: refused(
        with_token(mint(A), "SELECT 1") + EMAILS, "tenant token rejected: missing")
    yield "TEST", "token set in a rolled back transaction is gone in the next", lambda: refused(
        f"BEGIN; SET LOCAL app.tenant_token = '{mint(A)}'; ROLLBACK; {EMAILS}",
        "tenant token rejected: missing")
    yield "TEST", "rolled back savepoint restores the previous tenant token", lambda: sees(with_token(mint(A),
        f"SAVEPOINT s; SET LOCAL app.tenant_token = '{mint(B)}'; ROLLBACK TO SAVEPOINT s; {EMAILS}"),
        ["one@a.example"])
    yield "TEST", "application role cannot read the key table", lambda: refused(
        "SELECT secret FROM app_private.tenant_keys", "permission denied")
    yield "TEST", "application role cannot add or change keys", lambda: refused(
        "INSERT INTO app_private.tenant_keys VALUES ('k7', 'x'::bytea, 'active')", "permission denied")
    yield "TEST", "application role cannot call the pgcrypto functions directly", lambda: refused(
        "SELECT app_private.hmac('a', 'b', 'sha256')", "permission denied")

    def rotation():
        admin(f"INSERT INTO app_private.tenant_keys (kid, secret, state) VALUES ('k2', decode('{KEY2}', 'hex'), 'active')")
        admin("UPDATE app_private.tenant_keys SET state = 'verify-only' WHERE kid = 'k1'")
        sees(with_token(mint(A, "k1", KEY1), EMAILS), ["one@a.example"])
        sees(with_token(mint(A, "k2", KEY2), EMAILS), ["one@a.example"])
        admin("UPDATE app_private.tenant_keys SET state = 'retired' WHERE kid = 'k1'")
        refused(with_token(mint(A, "k1", KEY1), EMAILS), "tenant token rejected: unknown-kid")
        sees(with_token(mint(A, "k2", KEY2), EMAILS), ["one@a.example"])

    yield "TEST", "rotation: verify-only still verifies, retired is rejected at once, new key signs", rotation

    def definers():
        out = admin("SELECT n.nspname || '.' || p.proname || ' owner=' || pg_get_userbyid(p.proowner) "
                    "|| ' path=' || coalesce(array_to_string(p.proconfig, ','), 'NONE') "
                    "FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace "
                    "WHERE p.prosecdef AND n.nspname NOT IN ('pg_catalog', 'information_schema')")
        assert out == ["app_verify.verify_tenant owner=mr_verifier path=search_path=pg_catalog, app_private"], out

    yield "TEST", "exactly one security definer function exists, owned by mr_verifier with a pinned search_path", definers
    yield "TEST", "mr_verifier has no privilege attribute, owns nothing in app, holds no grant on app tables", lambda: sees(
        "SELECT count(*) FROM (SELECT 1 FROM pg_roles WHERE rolname = 'mr_verifier' AND (rolsuper OR rolbypassrls OR rolcreaterole OR rolcanlogin) "
        "UNION ALL SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'app' AND pg_get_userbyid(c.relowner) = 'mr_verifier' "
        "UNION ALL SELECT 1 FROM information_schema.role_table_grants WHERE grantee = 'mr_verifier' AND table_schema = 'app') x",
        ["0"], "postgres")
    for name in CATALOGUE_CHECKS:
        yield "TEST", "reference catalogue still holds: " + name, lambda name=name: sees(CATALOGUE[name], [], "postgres")
    yield "TEST", "reference catalogue: no security definer function in the app schema", lambda: sees(
        CATALOGUE["no security definer function"], [], "postgres")

    yield "HAZARD", "a valid token set at session level survives into the next transaction", lambda: sees(
        f"SET app.tenant_token = '{mint(A, 'k2', KEY2)}'; BEGIN; {EMAILS}; COMMIT;", ["one@a.example"])

    def session_token_expires():
        token = mint(A, 'k2', KEY2, ttl=3)
        sees(f"SET app.tenant_token = '{token}'; BEGIN; {EMAILS}; COMMIT;", ["one@a.example"])
        time.sleep(4)
        ok, out, err = q(f"SET app.tenant_token = '{token}'; BEGIN; {EMAILS}; COMMIT;")
        assert not ok and "expired" in err, (out, err)

    yield "HAZARD", "a session-level token is dead after its short lifetime", session_token_expires


def main():
    results = []
    with Cluster() as db:
        ok, _, err = db.session("CREATE DATABASE mr", "postgres", "postgres")
        assert ok, err
        for sql in ((HERE / "reference_schema.sql").read_text(encoding="utf-8"), MIGRATION.read_text(encoding="utf-8")):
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
