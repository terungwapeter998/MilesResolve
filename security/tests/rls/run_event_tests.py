"""Event delivery and ingestion tests (Phase 8), against a real, throwaway PostgreSQL cluster.

Usage: python run_event_tests.py     (needs PostgreSQL binaries and Node >= 22.18)
SQL cases attack the schema as each runtime role; events_check.mjs drives the real HTTP handler and relay; then the database
is restarted and the work it held is delivered.
"""
import os
import secrets
import subprocess
import sys
import tempfile
import time
from pathlib import Path

from run_data_integrity_tests import BEFORE, PHASE7
from run_rls_tests import A, B, CATALOGUE, HERE, Cluster
from run_signed_context_tests import KEY1, mint, with_token

BACKLOG = ("SELECT consumer, state, count(*) AS deliveries, count(DISTINCT tenant_id) AS tenants, "
           "extract(epoch FROM now() - min(created_at))::int AS oldest_seconds FROM app.event_delivery "
           "WHERE state IN ('pending', 'parked') GROUP BY consumer, state ORDER BY consumer, state")
SUBSCRIPTIONS = ("INSERT INTO events.subscription (consumer, type, ordered) VALUES "
                 "('test.recorder', 'interaction.received', false), ('test.ordered', 'interaction.received', true)")


def build(db):
    ok, _, err = db.session("CREATE DATABASE mr", "postgres", "postgres")
    assert ok, err
    for path in [*BEFORE, *PHASE7]:
        ok, _, err = db.session(open(path, encoding="utf-8").read(), "postgres")
        assert ok, f"{path}: {err}"
    for sql, user in ((f"INSERT INTO app_private.tenant_keys (kid, secret, state) VALUES ('k1', decode('{KEY1}', 'hex'), 'active')", "postgres"),
                      (SUBSCRIPTIONS, "postgres")):
        ok, _, err = db.session(sql, user)
        assert ok, err
    for tenant, name in ((A, "tenant-a"), (B, "tenant-b")):
        for sql, user in ((f"INSERT INTO platform.tenant (id, idempotency_key, display_name, jurisdiction, data_region) "
                           f"VALUES ('{tenant}', 'seed-{name}-0001', '{name}', 'NG', 'ng-lagos-1')", "postgres"),
                          (f"SELECT platform.transition_tenant('{tenant}', 'active', 'seed', 1)", "mr_platform")):
            ok, _, err = db.session(sql, user)
            assert ok, err


def sql_cases(db):
    """(name, sql, user, needle or None, expected output). needle: the statement must fail with it."""
    a, b = mint(A), mint(B)
    denied = "permission denied"
    return [
        ("tenant A reads none of B's events, deliveries or receipts",
         with_token(a, f"SELECT (SELECT count(*) FROM app.event WHERE tenant_id = '{B}') + (SELECT count(*) FROM app.event_delivery "
                       f"WHERE tenant_id = '{B}') + (SELECT count(*) FROM app.inbound_receipt WHERE tenant_id = '{B}')"), "mr_app", None, ["0"]),
        ("tenant B sees its own events", with_token(b, "SELECT count(*) > 0 FROM app.event"), "mr_app", None, ["t"]),
        ("no token, no events", "SELECT count(*) FROM app.event", "mr_app", "tenant token rejected", None),
        ("the application role cannot publish a received interaction",
         with_token(a, f"INSERT INTO app.event (tenant_id, type, version, aggregate_type, aggregate_id, correlation_id, "
                       f"occurred_at, data) VALUES ('{A}', 'interaction.received', 1, 'x', gen_random_uuid(), gen_random_uuid(), "
                       f"now(), '{{}}')"), "mr_app", "does not publish", None),
        ("the application role cannot invent a delivery",
         with_token(a, f"INSERT INTO app.event_delivery (tenant_id, consumer, event_id, seq) SELECT tenant_id, 'test.other', id, seq "
                       f"FROM app.event LIMIT 1"), "mr_app", "created only with its event", None),
        ("a role that may insert events still cannot publish a type another role owns",
         "INSERT INTO events.event_type VALUES ('test.other', 1, 'kernel', 'technical', 'internal', 'mr_app') ON CONFLICT DO NOTHING",
         "postgres", None, []),
        ("publishing another role's type is refused", with_token(a, f"INSERT INTO app.event (tenant_id, type, version, aggregate_type, "
                       f"aggregate_id, correlation_id, occurred_at, data) VALUES ('{A}', 'test.other', 1, 'x', gen_random_uuid(), "
                       f"gen_random_uuid(), now(), '{{}}')"), "mr_ingress", "does not publish", None),
        ("the application role cannot read raw content", with_token(a, "SELECT body FROM app.inbound_receipt"), "mr_app", denied, None),
        ("the application role cannot read secret references", with_token(a, "SELECT secret_ref FROM app.inbound_connection"), "mr_app", denied, None),
        ("the application role cannot forge a receipt", with_token(a, f"INSERT INTO app.inbound_receipt (tenant_id) VALUES ('{A}')"), "mr_app", denied, None),
        ("the ingress role cannot write for a tenant other than its token's",
         with_token(a, f"INSERT INTO app.inbound_receipt (tenant_id, connection_id, provider_message_id, body_sha256, content_type, "
                       f"signed_at, secret_slot, normalization_version, status, correlation_id) SELECT tenant_id, id, 'msg-crosstenant', "
                       f"repeat('0', 64), 'application/json', now(), 0, 1, 'accepted', gen_random_uuid() FROM app.inbound_connection "
                       f"WHERE tenant_id = '{B}' LIMIT 1"), "mr_ingress", "row-level security", None),
        ("the ingress role has nothing without a token", "SELECT count(*) FROM app.inbound_receipt", "mr_ingress", "tenant token rejected", None),
        ("the monitoring query in the operations guide runs as the relay role", BACKLOG + "; SELECT 'ran'", "mr_relay", None, None),
        ("the relay role cannot read event content", "SELECT data FROM app.event", "mr_relay", denied, None),
        ("the relay role cannot read receipts", "SELECT id FROM app.inbound_receipt", "mr_relay", denied, None),
        ("the relay role cannot un-finish a delivery", "UPDATE app.event_delivery SET state = 'pending' WHERE state = 'processed'",
         "mr_relay", "processed is final", None),
        ("the relay role cannot un-park a delivery", "UPDATE app.event_delivery SET state = 'pending' WHERE state = 'parked'",
         "mr_relay", "needs an operator", None),
        ("the relay role cannot claim that work was done", "UPDATE app.event_delivery SET state = 'processed' WHERE state = 'pending'",
         "mr_relay", "only the consuming transaction", None),
        ("nobody can skip waiting work without an operator record", "UPDATE app.event_delivery SET state = 'skipped' WHERE state = 'pending'",
         "mr_relay", "needs an operator", None),
        ("the application role cannot skip work either", with_token(a, "UPDATE app.event_delivery SET state = 'skipped' WHERE state = 'pending'"),
         "mr_app", "needs an operator", None),
        ("the platform role cannot un-park with a plain update, only with a recorded action",
         "UPDATE app.event_delivery SET state = 'pending' WHERE state = 'parked'", "mr_platform", "needs a recorded action", None),
        ("an operator record cannot name someone who is not an operator",
         "INSERT INTO app.event_replay (tenant_id, consumer, event_id, action, operator, db_user, reason, prior_attempts) "
         "SELECT tenant_id, consumer, event_id, 'skip', gen_random_uuid(), 'x', 'a reason long enough to pass the check', attempts "
         "FROM app.event_delivery WHERE state = 'parked' LIMIT 1", "mr_platform", "live second-factor session", None),
        ("the platform role cannot read event content", "SELECT data FROM app.event", "mr_platform", denied, None),
        ("events cannot be edited, even by a superuser", "UPDATE app.event SET data = '{}'", "postgres", "never changed", None),
        ("events cannot be truncated", "TRUNCATE app.event CASCADE", "postgres", "never changed", None),
        ("deliveries cannot be deleted", "DELETE FROM app.event_delivery", "postgres", "never removed", None),
        ("a receipt cannot be rewritten", "UPDATE app.inbound_receipt SET status = 'accepted', reason = NULL, body_sha256 = repeat('1', 64)",
         "postgres", "only the content can be erased", None),
        ("not even a superuser erases content without a record", "UPDATE app.inbound_receipt SET body = NULL",
         "postgres", "needs a recorded erasure", None),
        *[("catalogue: " + name, f"SELECT count(*) FROM ({query}) x WHERE x::text !~ '(membership_principal_fk|role_assignment_role_fkey|"
           f"readable|administrator_guard|relay_keys|operator_redrive|operator_log|ingress_route|operator_manage|"
           f"operator_hold|operator_erasure|operator_content|retention_receipts|retention_connections|retention_holds|"
           f"retention_log|operator_session_lookup|"
           # Phase 9 and AI: maintenance discovery and erasure (their column grants are tested in those suites), and two
           # references to platform-wide catalogues. Phase 11: the worker's narrower read policies (run_knowledge_tests.py)
           f"retention_erased_customers|retention_tenants|retention_links|monitoring|retention_erases|operator_erases|"
           f"queue_discovery|system_reads|citable_lookup|customer_fact_attribute_fkey|ai_attempt_model_fkey)'", "postgres", None, ["0"])
          for name, query in CATALOGUE.items()],
    ]


def node(db, *args):
    done = subprocess.run(["node", str(HERE / "events_check.mjs"), str(db.port), *args], capture_output=True, text=True,
                          encoding="utf-8", timeout=300, env={**os.environ, "MR_TEST_KEY": KEY1})
    lines = done.stdout.splitlines()
    if done.returncode != 0 and not any(x.startswith("FAIL") for x in lines):
        lines.append(f"FAIL events_check did not finish: {done.stderr[-1500:]}")
    return [x for x in lines if x.startswith(("PASS", "FAIL"))]


def migration_cases():
    """An empty cluster, built only by the runner from the manifest: no test fixture."""
    out = []
    with Cluster() as db:
        ok, _, err = db.session("CREATE DATABASE mr", "postgres", "postgres")
        assert ok, err
        env = {**os.environ, "PGHOST": "127.0.0.1", "PGPORT": str(db.port), "PGDATABASE": "mr", "PGUSER": "postgres"}

        def run(*args):
            done = subprocess.run([sys.executable, str(HERE.parents[2] / "tools" / "db" / "migrate.py"), *args], env=env,
                                  capture_output=True, text=True, encoding="utf-8", timeout=300)
            return done.returncode, done.stdout, done.stderr

        def check(name, good, detail=""):
            out.append(f"PASS {name}" if good else f"FAIL {name}: {detail[-600:]}")

        code, stdout, stderr = run()
        check("the runner builds an empty database from the manifest alone", code == 0 and stdout.count("applied ") >= 12, stdout + stderr)
        code, stdout, stderr = run()
        check("a second run applies nothing", code == 0 and "applied " not in stdout, stdout + stderr)
        code, stdout, stderr = run("--status")
        check("status shows nothing pending", code == 0 and "pending " not in stdout, stdout + stderr)
        with tempfile.TemporaryDirectory() as secrets_dir:
            password = secrets.token_hex(16)
            for name, value in (("mr_ingress", password), ("token.key", KEY1), ("token.kid", "k1")):
                Path(secrets_dir, name).write_text(value + "\n", encoding="utf-8")
            done = subprocess.run([sys.executable, str(HERE.parents[2] / "tools" / "db" / "provision.py"), secrets_dir], env=env,
                                  capture_output=True, text=True, encoding="utf-8", timeout=60)
            ok, stored, _ = db.session("SELECT rolpassword LIKE 'SCRAM-SHA-256$%' FROM pg_authid WHERE rolname = 'mr_ingress'", "postgres")
            ok2, keys, _ = db.session("SELECT count(*) FROM app_private.tenant_keys WHERE kid = 'k1' AND state = 'active'", "postgres")
            check("provisioning sets a hashed password and the signing key, and prints neither",
                  done.returncode == 0 and stored == ["t"] and keys == ["1"] and password not in done.stdout and KEY1 not in done.stdout,
                  done.stdout + done.stderr)
            # make the server demand the password, then log in with it
            hba = db.dir / "data" / "pg_hba.conf"
            hba.write_text("host all mr_ingress 127.0.0.1/32 scram-sha-256\n" + hba.read_text(encoding="utf-8"), encoding="utf-8")
            db.run("pg_ctl", "-D", str(db.dir / "data"), "reload")
            time.sleep(1)
            login = lambda pw: subprocess.run(["psql", "-X", "-w", "-t", "-A", "-h", "127.0.0.1", "-p", str(db.port), "-U", "mr_ingress",
                                               "-d", "mr", "-c", "SELECT 1"], env={**os.environ, "PGPASSWORD": pw},
                                              capture_output=True, text=True, timeout=30).returncode
            check("the provisioned password logs in and a wrong one does not", login(password) == 0 and login("wrong-password-000000") != 0)
        ok, _, err = db.session("UPDATE mr_meta.schema_migration SET sha256 = 'x' WHERE name LIKE '%001_foundation.sql'", "postgres")
        assert ok, err
        code, stdout, stderr = run()
        check("an applied migration that no longer matches stops the runner", code != 0 and "have changed" in stderr, stderr)
    return out


def main():
    results = []
    with Cluster() as db:
        build(db)
        results += node(db)
        for name, sql, user, needle, expected in sql_cases(db):
            ok, out, err = db.session(sql, user)
            good = (not ok and needle in err) if needle else (ok and (expected is None or out == expected) and (expected is not None or out[-1] == 'ran'))
            results.append(f"PASS {name}" if good else f"FAIL {name}: ok={ok} out={out} err={err.strip()[:200]}")
        data = str(db.dir / "data")
        db.run("pg_ctl", "-D", data, "-m", "fast", "-l", str(db.dir / "server.log"), "-w", "restart")
        results += node(db, "after-restart")
    results += migration_cases()
    failed = [r for r in results if r.startswith("FAIL")]
    print("\n".join(results))
    print(f"{len(results)} cases; {len(failed)} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
