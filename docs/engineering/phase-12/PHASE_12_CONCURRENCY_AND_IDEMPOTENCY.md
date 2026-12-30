# Phase 12 — Concurrency and idempotency

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

Claiming: `FOR UPDATE SKIP LOCKED`. One task per (task, message, generation). Budget, quota and concurrency under a per-tenant
advisory lock. An attempt is settled once. Asking again while a task is unfinished returns it.
No idempotency is offered by providers for these calls, so exactly-once billing is not claimed: a task with a request that may have
been billed is never sent again without a person asking.
Not tested with truly parallel workers: budget and claim races rest on the lock and on review.
