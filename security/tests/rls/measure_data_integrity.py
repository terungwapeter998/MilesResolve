"""Latency of the access decision, an idempotency claim and a locked administrative change (Phase 7). Not a test.

Usage: python measure_data_integrity.py     (needs PostgreSQL binaries including pgbench, and Node >= 22.18)
A throwaway cluster on this machine with default settings: the figures compare paths, they are not capacity claims.
"""
import subprocess
import tempfile
from pathlib import Path

from run_data_integrity_tests import BEFORE, PHASE7, seed
from run_rls_tests import A, Cluster
from run_signed_context_tests import mint, with_token

SECONDS = 15


def main():
    with Cluster() as db, tempfile.TemporaryDirectory() as tmp:
        def admin(sql):
            ok, out, err = db.session(sql, "postgres")
            assert ok, err
            return out

        ok, _, err = db.session("CREATE DATABASE mr", "postgres", "postgres")
        assert ok, err
        for path in BEFORE:
            admin(path.read_text(encoding="utf-8"))
        seeded = seed(db)
        for path in PHASE7:
            admin(open(path, encoding="utf-8").read())
        admin(f"INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) VALUES "
              f"('{A}', '{seeded['membership']}', 'tenant_admin', '{seeded['membership']}')")
        print("PostgreSQL", admin("SHOW server_version")[0])

        def bench(label, clients, statement):
            # tokens live at most 60 s, so each run mints its own
            script = Path(tmp) / "s.sql"
            script.write_text("\\set n random(1, 2000000000)\n" + with_token(mint(A, sub=seeded["principal"], mfa=True), statement)
                              .replace("; ", ";\n") + "\n", encoding="utf-8")
            done = subprocess.run([str(db.bin / "pgbench"), "-h", "127.0.0.1", "-p", str(db.port), "-U", "mr_app", "-n", "-f",
                                   str(script), "-c", str(clients), "-j", str(min(clients, 4)), "-T", str(SECONDS),
                                   "--log", f"--log-prefix={tmp}/log{label}{clients}", "mr"], capture_output=True, text=True)
            assert done.returncode == 0, done.stderr
            micros = sorted(int(line.split()[2]) for f in Path(tmp).glob(f"log{label}{clients}.*") for line in f.read_text().splitlines())
            pct = lambda p: micros[min(len(micros) - 1, int(len(micros) * p))] / 1000
            print(f"{label:24} clients={clients:2} n={len(micros):6} tps={len(micros) / SECONDS:7.0f} "
                  f"p50={pct(.50):6.2f}ms p95={pct(.95):6.2f}ms p99={pct(.99):6.2f}ms")

        for clients in (1, 16):
            bench("decide", clients, "SELECT app.decide('membership.read')")
            bench("lock_authority", clients, "SELECT app.lock_authority()")
            bench("claim_new", clients, "SELECT app.idempotency_claim('bench.run', 'key-' || :n, repeat('a', 64))")
            bench("claim_replay", clients, "SELECT app.idempotency_claim('bench.run', 'key-same', repeat('a', 64))")


if __name__ == "__main__":
    main()
