# Phase 13 — Task intake and execution context

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

1. A signed-in person asks in the console. The database requires `ai.use` and records them as requester.
2. The worker claims the task and checks the workspace AI policy and that the message still exists.
3. Admission (database): agent active, workspace allows it, concurrent and hourly limits.
4. The context is built by the worker, never from the request: tenant, requester, receipt, redacted message, definition.

The model never supplies or sees a tenant, principal or customer id. The customer is looked up from the message. Facts come from
`assembleContext` with purpose `ai_assist`, which withholds sensitive values; only profile facts are asked for, at most 20.
Knowledge is at most 3 passages approved for customers.

No idempotency key from the caller: asking again while a run is queued or running returns that task.
A task refused before a run exists (disabled, busy, rate limit, no requester) is recorded on the task and opens **no handoff**.
