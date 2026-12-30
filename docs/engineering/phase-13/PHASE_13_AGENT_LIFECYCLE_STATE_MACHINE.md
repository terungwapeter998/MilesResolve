# Phase 13 — Run lifecycle

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

| From | May become |
|---|---|
| received | planning, failed, cancelled, timed_out, requires_review |
| planning | executing, handed_off, failed, cancelled, timed_out, requires_review |
| executing | composing, handed_off, failed, cancelled, timed_out, requires_review |
| composing | completed, handed_off, failed, cancelled, timed_out, requires_review |
| completed, handed_off, failed, cancelled, timed_out, requires_review | nothing |

The same table is in `domain/run.ts` and in the database guard (`001_agent_runtime.sql`). Only the system moves a run; a person
may only set `cancel_requested`. Each move is a compare-and-swap on the current state; a move to a final state publishes
`agent.run_finished` in the same transaction.

**Completed means a draft exists and awaits a person.** It does not mean the customer was answered or the matter resolved.
`requires_review` means the outcome of a write is unknown or a worker stopped part-way.

The brief's approval, verification and replanning states are absent: there is nothing to approve before a read, no external
operation to verify, and no replanning.
