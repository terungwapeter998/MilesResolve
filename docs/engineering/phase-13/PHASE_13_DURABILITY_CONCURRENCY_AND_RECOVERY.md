# Phase 13 — Durability, concurrency and recovery

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

Claiming uses `FOR UPDATE SKIP LOCKED`; one run per task; one step per (run, number); state moves compare the old state;
admission counts under a per-tenant advisory lock. A stale worker is fenced by run state: it cannot add a step or draft once
the run has ended or been asked to stop.

| Stop point | Result after take-over (10 min) |
|---|---|
| Before admission | Task runs normally |
| Run created, no paid request | Task failed `interrupted`, run requires_review |
| After a paid model request | Not sent again; `submission_unknown` or `answer_lost`; run requires_review |
| During a read | requires_review; nothing changed |
| During the draft insert | One transaction: the draft exists or does not |
| Draft stored, state not moved | Run requires_review; the draft remains for review |

No heartbeat or lease: a run cannot last longer than its two-minute limit, well inside the take-over time.
Retries: none. Dead letters: the handoff queue.
