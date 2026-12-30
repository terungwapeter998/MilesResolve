# Phase 13 — Memory and state

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

No memory across runs. Within a run, the message and tool results live in the worker process and are gone when it ends.
Stored: states, step outcomes, argument digests, source version ids, the draft. Stored data grants no permission.
A run is never resumed: after interruption it becomes requires_review.
