# Phase 12 — Storage

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

**Decision:** registry, prompts, routes, evaluations and spend in schema `ai` (platform data, operator-written, append-only where
history matters); policy, tasks, attempts, proposals and the hash-chained event record in `app` under forced row security.
**Not stored:** prompts as sent, raw responses, provider error text. A proposal's text is erased with its message.
**Money:** integer millionths of a US dollar. One currency.
