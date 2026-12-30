# Phase 12 — System architecture

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

```
console / events -> app.ai_task (queued)
worker: claim -> policy -> content (restricted login) -> redact, classify -> eligibility over route -> store routing
        -> attempt row (database reserves budget, quota, concurrency; re-checks provider, model, retention, region, class)
        -> adapter -> provider -> validate -> settle attempt -> proposal or interpretation -> task finished
operator: apps/ai-admin -> ai.provider, ai.model, ai.prompt, ai.route, ai.evaluation, ai.evaluation_spend
```
One module (`modules/ai-runtime`), no network service of its own. Callers give a task name and a message id, never a prompt, model,
endpoint or tenant. The agent runtime uses the same path through `ask`.
