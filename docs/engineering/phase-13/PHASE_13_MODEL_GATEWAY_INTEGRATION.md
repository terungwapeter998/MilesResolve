# Phase 13 — Model gateway integration

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

An agent run is an AI task, so it uses Phase 12's queue, routing, eligibility, budget, attempt records and no-resend rule.
`ask` makes one call for `agent_plan` or `agent_compose`: route and evaluation per name, structured output validated locally.
No provider is called outside the gateway (architecture test).

Data classification counts the message **and** the tool results. Text is redacted and framed as data before sending.

Two calls per run at most. A provider failure ends the run with the gateway's code. A run that loses its worker after a paid
request is ended, not repeated. A full concurrency slot fails an agent run instead of re-queueing it (gap).
