# Phase 12 — Runbooks

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

None of these has been rehearsed.
**Provider outage:** `set-provider <p> DISABLED "why"`; re-enable after `probe`.
**Authentication failure (alert ModelKeyRefused):** write a new key into the key file; no restart. Then `probe`.
**Key rotation:** replace the file; revoke the old key at the provider.
**Model retirement:** add and evaluate the successor, `publish` the route, then `set-state <m> DEPRECATED`, later REVOKED.
**Budget or quota exhausted:** the workspace administrator reads spend on the AI page and decides on the limit.
**Abnormal spend:** disable the provider or set the workspace quota to 0; compare `ai_attempt` with the provider's invoice.
**Breaker open:** check the provider's status; it closes itself on the first success.
**Invalid answers spike:** `rollback-route`, or disable the model; evaluate again.
**Unknown outcomes:** find the attempt's request id in the provider's console; a person may ask for the task again.
**Database outage:** the worker stops claiming and resumes; tasks left running are taken up after ten minutes and are not re-sent
if a request may have been billed.
**Configuration rollback:** `rollback-route <task> <version> "why"`.
