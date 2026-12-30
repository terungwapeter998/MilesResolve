# Phase 13 — Events and workflow

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

One event, `agent.run_finished` (run id, state, reason), written with the final move. No subscriber yet. A run ended by the
database after a stopped worker publishes none (gap). Other history is in the hash-chained AI ledger (`agent.run_started`,
`agent.tool_started`, handoff and policy changes), which is not an event stream.

Phase 17: a run is one bounded, under-two-minute preparation of a draft. Anything long-running, compensating or spanning
business steps belongs to Phase 17 and is not built here.
