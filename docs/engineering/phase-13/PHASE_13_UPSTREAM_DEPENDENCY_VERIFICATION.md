# Phase 13 — Upstream dependency verification

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

| Phase | What Phase 13 uses | Where | Verified for this phase |
|---|---|---|---|
| 5 tenancy | Signed tenant tokens, forced RLS | `withTenant`, policies in the two agent migrations | By reading |
| 6 identity | `app.decide` for the requester | `apps/worker/agent.ts` `permitted` | By reading; never run from the worker |
| 7 data | Constraints, triggers, ownership register | `libs/agent-runtime/sql` | Not run |
| 8 events | `publish`, contract file | `agent.run_finished.v1` | Not run |
| 9 customer | `assembleContext`, purpose `ai_assist` | read tool | By reading |
| 10 interpretation | **Not consumed.** The plan is made from the redacted message | | |
| 11 knowledge | `search`, purpose `customer_reply` | read tool | By reading |
| 12 gateway | Routing, budget, attempts, validation | `ai-runtime` `ask` | Not run since the retry, metrics and context-limit changes |
| 14 evaluation | Absent; only per-task `evaluate` | | |
| 15–19 | Absent | | |

Gaps that limit Phase 13: no policy, approval, workflow, execution or ledger authority (15–19); Phase 14 has no harness, which the
roadmap (D-8) puts before this phase; Phase 10 output is not an input.
