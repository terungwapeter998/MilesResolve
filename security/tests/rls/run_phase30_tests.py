"""Behaviour of the later phases that the earlier suites do not reach: isolation across twenty workspaces, legal holds against
the purges, webhook delivery, and billing rules. Against a real, throwaway PostgreSQL cluster.

Usage: python run_phase30_tests.py     (needs PostgreSQL binaries and Node >= 22.18)
"""
import os
import subprocess
import sys

from run_event_tests import build
from run_rls_tests import HERE, Cluster
from run_signed_context_tests import KEY1


def main():
    with Cluster() as db:
        build(db)
        done = subprocess.run(["node", str(HERE / "phase30_check.mjs"), str(db.port)], capture_output=True, text=True,
                              encoding="utf-8", timeout=400, env={**os.environ, "MR_TEST_KEY": KEY1})
    results = [x for x in done.stdout.splitlines() if x.startswith(("PASS", "FAIL"))]
    if done.returncode != 0 and not any(x.startswith("FAIL") for x in results):
        results.append(f"FAIL did not finish: {done.stderr[-2000:]}")
    failed = [r for r in results if r.startswith("FAIL")]
    print("\n".join(results))
    print(f"{len(results)} cases; {len(failed)} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
