# Phase 13 — Tool execution broker

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

`invoke` in `application/execute.ts` is the only call to an adapter. In order: arguments; definition; off switch; adapter
present; permission (fails closed); record intent (database fence, one per step); run with timeout; check size and shape;
record outcome.

| What happens | Read | Write |
|---|---|---|
| Error or timeout | step failed, handoff | outcome unknown, requires_review |
| Bad answer | failed, handoff | unknown, requires_review |
| Permission refused | denied, handoff | denied, handoff |
| Intent refused | cancelled, or requires_review | same |

Invocation identity is made by the runtime (run and step), never taken from the model. Exactly-once is not claimed; the only
write is a database insert with one row per task.
