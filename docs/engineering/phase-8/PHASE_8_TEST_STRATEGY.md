# Test strategy

Status: written by the development agent for this phase; not independently reviewed.

| Layer | File | What |
|---|---|---|
| Unit | `libs/events/test`, `modules/interaction/test`, `apps/test` | contracts, backoff, classification, signature, HTTP mapping |
| Integration and concurrency | `security/tests/rls/events_check.mjs` | real handler, relay, roles; duplicates, races, crash, ordering, fairness, email, retention, operator sessions, both processes |
| Adversarial SQL | `security/tests/rls/run_event_tests.py` | each role attacking; catalogue checks; restart; empty-database migration and provisioning |
| Regression | existing five database suites, `npm run verify` | earlier phases |
| Measurement | `measure_events.py` | not pass or fail |

Run: `npm run verify`, `python security/tests/rls/run_event_tests.py` (PostgreSQL 16, Node 24).
Not covered: container build and compose run, TLS, a Prometheus scrape, network partition, disk exhaustion, deployment during consumption, long soak, large tenant counts, Linux (runs only when CI runs).
