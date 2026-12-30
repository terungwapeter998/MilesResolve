# Phase 12 — Invocation states

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

Task: queued -> running -> succeeded | failed | denied; running -> queued when no concurrency slot is free. Enforced by trigger.
Attempt: inserted with no outcome -> exactly one of ok, a finish reason, an error category or submission_unknown.
The brief's finer states (admitted, submitted, accepted, validated, reconciled) are not separate columns: admitted is the attempt
row, submitted and accepted cannot be told apart over one request, validated is task success, reconciled is the settled attempt.
No cancellation of a single-model task exists.
