"""Moves a workspace between two real, throwaway databases with tools/db/tenant_move.py, and checks what each side is left with.

Usage: python run_move_tests.py     (needs PostgreSQL binaries)
"""
import os
import subprocess
import sys
import uuid
from pathlib import Path

from run_event_tests import build
from run_rls_tests import Cluster

TOOL = Path(__file__).resolve().parents[3] / "tools" / "db" / "tenant_move.py"


def main():
    results = []
    tenant, other, person, asker, approver, move = (str(uuid.uuid4()) for _ in range(6))

    def check(name, passed, detail=""):
        results.append(passed)
        print(f"{'PASS' if passed else 'FAIL'} {name}" + ("" if passed else f": {detail}"))

    with Cluster() as db:
        build(db)

        def sql(text, base="mr", quiet=False):
            ok, out, err = db.session(text, "postgres", base)
            assert ok or quiet, f"{base}: {err}"
            return out

        def seed(text, base="mr"):
            return sql(f"BEGIN; SET LOCAL session_replication_role = replica; {text}; COMMIT", base)

        # the harness applies the files itself, so it keeps no migration ledger; the tool compares the two
        sql("CREATE SCHEMA IF NOT EXISTS mr_meta; CREATE TABLE IF NOT EXISTS mr_meta.schema_migration (name text, sha256 text)")
        ok, _, err = db.session("CREATE DATABASE dest TEMPLATE mr", "postgres", "postgres")
        assert ok, err
        for base, region in (("mr", "ng-lagos-1"), ("dest", "eu-west-1")):
            seed(f"INSERT INTO platform.region (id, location, state, requested_by) VALUES ('ng-lagos-1', 'Lagos', 'active', '{asker}'), "
                 f"('eu-west-1', 'Dublin', 'active', '{asker}') ON CONFLICT (id) DO UPDATE SET state = 'active'", base)
            seed(f"DELETE FROM platform.deployment_region; INSERT INTO platform.deployment_region (region, operator) "
                 f"VALUES ('{region}', '{asker}')", base)
            seed(f"INSERT INTO platform.residency_profile (key, version, external_delivery, note, requested_by, approved_by) "
                 f"VALUES ('open', 1, true, 'no restriction for the drill', '{asker}', '{approver}')", base)
        # the destination's catalogues were written by its own migration run: same entries, other moments
        seed("DO $$ DECLARE c record; BEGIN FOR c IN SELECT table_schema s, table_name t, column_name n FROM information_schema.columns "
             "WHERE table_schema IN ('identity', 'ai', 'events') AND data_type = 'timestamp with time zone' LOOP "
             "EXECUTE format('UPDATE %I.%I SET %I = %I + interval ''1 day''', c.s, c.t, c.n, c.n); END LOOP; END $$", "dest")

        for t, name in ((tenant, "moving"), (other, "staying")):
            sql(f"INSERT INTO platform.tenant (id, idempotency_key, display_name, jurisdiction, data_region) "
                f"VALUES ('{t}', 'move-{t}', '{name}', 'NG', 'ng-lagos-1')")
            sql(f"SELECT platform.transition_tenant('{t}', 'active', 'seed', 1)")
        seed(f"INSERT INTO platform.tenant_region (tenant_id, region, profile_key, profile_version, requested_by, approved_by, approved_at) "
             f"VALUES ('{tenant}', 'ng-lagos-1', 'open', 1, '{asker}', '{approver}', now())")
        seed(f"INSERT INTO identity.principal (id, kind) VALUES ('{person}', 'human')")
        seed(f"INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ('{tenant}', '{person}', 'active')")
        seed(f"INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) "
             f"SELECT tenant_id, id, 'tenant_admin', '{person}' FROM app.membership WHERE tenant_id = '{tenant}'")
        seed(f"INSERT INTO app.identity_source (tenant_id, system, account, label, authoritative) "
             f"VALUES ('{tenant}', 'provider', 'crm', 'crm', true), ('{other}', 'provider', 'crm', 'crm', true)")
        seed(f"INSERT INTO platform.tenant_move (id, tenant_id, from_region, to_region, reason, requested_by, approved_by, state) "
             f"VALUES ('{move}', '{tenant}', 'ng-lagos-1', 'eu-west-1', 'moved for the recovery drill', '{asker}', '{approver}', 'frozen')")
        # what the workers would have finished before a person moves a workspace
        seed(f"UPDATE app.event_delivery SET state = 'done' WHERE tenant_id = '{tenant}' AND state = 'pending'")
        seed(f"DELETE FROM ledger.intake WHERE tenant_id = '{tenant}'")

        def tool(command):
            conn = f"host=127.0.0.1 port={db.port} user=postgres dbname="
            done = subprocess.run([sys.executable, str(TOOL), command, move, "--source", conn + "mr", "--destination", conn + "dest"],
                                  capture_output=True, text=True, encoding="utf-8", timeout=300,
                                  env={**os.environ, "PATH": f"{db.bin}{os.pathsep}{os.environ['PATH']}"})
            return done.returncode, (done.stdout + done.stderr)[-1500:]

        state = lambda base: sql(f"SELECT state FROM platform.tenant_move WHERE id = '{move}'", base)
        count = lambda base, table, t: int(sql(f"SELECT count(*) FROM {table} WHERE tenant_id = '{t}'", base)[0])

        for command in ("preflight", "copy"):
            code, out = tool(command)
            check(f"{command} succeeds against a destination whose catalogues were stamped at other moments", code == 0, out)
        check("the workspace arrived, and no other workspace's rows with it",
              (count("dest", "app.membership", tenant), count("dest", "app.identity_source", tenant),
               count("dest", "app.identity_source", other)) == (1, 1, 0))
        check("it is not served at the destination before cutover", state("dest") == ["incoming"], state("dest"))

        seed(f"UPDATE platform.tenant_move SET state = 'aborted' WHERE id = '{move}'")
        code, out = tool("cutover")
        check("a move aborted at the source is not cut over, and the destination stays closed",
              code != 0 and state("mr") == ["aborted"] and state("dest") == ["incoming"], out)
        seed(f"UPDATE platform.tenant_move SET state = 'frozen' WHERE id = '{move}'")

        code, out = tool("cutover")
        check("cutover ends the source and opens the destination",
              code == 0 and state("mr") == ["moved"] and state("dest") == ["completed"], out)
        code, out = tool("cutover")
        check("running cutover again changes nothing", code == 0 and state("dest") == ["completed"], out)

    print(f"{len(results)} cases; {results.count(False)} failed")
    return 1 if False in results else 0


if __name__ == "__main__":
    sys.exit(main())
