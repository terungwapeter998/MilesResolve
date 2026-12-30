"""Gateway overhead against a throwaway PostgreSQL cluster, with a provider that answers at once. Not part of CI: the numbers
depend on the machine. Usage: python run_ai_perf.py   (MR_PERF_TASKS, MR_PERF_WORKERS)
"""
import os
import platform
import subprocess
import sys

from run_event_tests import build
from run_rls_tests import HERE, Cluster
from run_signed_context_tests import KEY1


def main():
    with Cluster() as db:
        build(db)
        done = subprocess.run(["node", str(HERE / "ai_perf.mjs"), str(db.port)], capture_output=True, text=True,
                              encoding="utf-8", timeout=900, env={**os.environ, "MR_TEST_KEY": KEY1})
    print(f"machine: {platform.system()} {platform.release()}, {os.cpu_count()} CPUs")
    print(done.stdout or done.stderr[-2000:])
    return done.returncode


if __name__ == "__main__":
    sys.exit(main())
