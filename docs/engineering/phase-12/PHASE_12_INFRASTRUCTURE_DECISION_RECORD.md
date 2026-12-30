# Phase 12 — Infrastructure

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

**Decision:** no new infrastructure. PostgreSQL is the queue (`FOR UPDATE SKIP LOCKED`), the budget ledger and the registry; the
existing worker runs the work.
**Rejected:** message broker (a second store to keep consistent); Redis for limits and breaker (limits are already atomic in the
database; a per-process breaker is enough for one worker); separate gateway service; vault product (mounted files are read per
request, so rotation needs no restart).
**Consequences:** breaker state is per process; queue throughput is bounded by the database.
