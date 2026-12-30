# Phase 13 — Tenant isolation

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

| Object | Isolation |
|---|---|
| `agent_run`, `agent_step`, `agent_handoff`, `agent_policy`, `agent_run_source` | Forced RLS on the signed tenant; composite keys |
| Tool reads | Requester's tenant token |
| Events | Phase 8 RLS |
| Definitions, tool switches | Platform-wide, no tenant data |
| Logs and metrics | No tenant or record ids as labels |

**Verification: not done.** `agent_check.mjs` has cross-tenant cases for requests, listing, limits and cancellation. It has not
been run. Gate G30 is not passed.
