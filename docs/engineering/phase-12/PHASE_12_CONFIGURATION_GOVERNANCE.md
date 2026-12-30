# Phase 12 — Configuration

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

Operator only, with a live second-factor session, every change recorded in `ai.change`. Prompts and routes are versioned and never
edited. `ai-admin publish <bundle.json> <reason>` applies prompts and routes in one transaction and refuses a model without a
passed evaluation for that task and prompt; `rollback-route` publishes an old version again. `set-route` remains and does not make
that evaluation check (eligibility still refuses such a model at run time). Emergency: `set-provider`, `set-state`.
One operator can do all of it alone: there is no second-person approval.
