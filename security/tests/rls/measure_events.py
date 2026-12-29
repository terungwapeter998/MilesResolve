"""Latency and throughput of ingestion and delivery on this machine. Not a test. Usage: python measure_events.py"""
import os
import subprocess

from run_event_tests import build
from run_rls_tests import HERE, Cluster
from run_signed_context_tests import KEY1

with Cluster() as db:
    build(db)
    db.session("DELETE FROM events.subscription WHERE consumer = 'test.ordered'", "postgres")
    subprocess.run(["node", str(HERE / "measure_events.mjs"), str(db.port)], check=True, env={**os.environ, "MR_TEST_KEY": KEY1})
    ok, out, _ = db.session("SELECT pg_size_pretty(pg_total_relation_size('app.inbound_receipt')), pg_size_pretty(pg_total_relation_size('app.event')), "
                            "pg_size_pretty(pg_total_relation_size('app.event_delivery'))", "postgres")
    print("size receipt|event|delivery:", out)
