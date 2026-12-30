# Phase 13 — Performance and capacity

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

**Nothing has been measured. No capacity claim is made.** Gate G39 is not passed.

Expected shape, to be tested: time is dominated by two model calls; the database work per run is a few dozen short
transactions. The worker runs AI tasks one at a time per pass across tenants, so throughput per worker is roughly one run per
two model calls. Admission takes a per-tenant lock and counts recent runs; it has an index on neither `state` nor
`created_at`, so watch it as history grows.

To measure: run latency split into provider and overhead, queue wait, admission under concurrency, several workers, one busy
tenant beside quiet ones.
