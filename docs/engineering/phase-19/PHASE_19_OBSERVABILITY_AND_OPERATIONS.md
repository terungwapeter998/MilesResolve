# Observability

Metrics: `mr_ledger_waiting`, `_oldest_waiting_seconds`, `_records`, `_open_cases`, `_broken_chains`, `_signing_unavailable`. Alerts in `deploy/alerts.yml`, group `milesresolve-ledger`. Console, Evidence: counts, last verification, cases, holds, retention, recent reading.

The scrape configuration must include the ledger's port 9090. Not measured: latencies, verification duration, export volume, storage growth. No payloads in metrics or logs.
