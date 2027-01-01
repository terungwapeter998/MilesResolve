# Phase 24: upstream dependencies

"Exercised": the Phase 24 database suite ran it. "Read": code inspected only.

| Phase | Use | Status |
|---|---|---|
| 5, 6 tenancy and permissions | row security, `support.read`, `support.work`, `support.manage` | exercised |
| 8 events | three event types written with each change | exercised; no consumer |
| 9 identity | `interaction_customer`, verified identifiers | exercised with links written directly by the test, not by Phase 9's own code |
| 13 agents | runs and steps refused under takeover | run refusal exercised; step refusal read only |
| 18 execution | reply refusal at request and send | **not exercised** |
| 19 evidence | `continuity.decision` producer | intake exercised; chaining not |
| 20 cases | reply target found through the case | read |
| 10 to 12, 15 to 17, 21 to 23 | not integrated | |
