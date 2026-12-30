# Phase 12 — Domain model

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

| Entity | Table | Changes |
|---|---|---|
| Provider | `ai.provider` | State by operator |
| Model | `ai.model` | State machine; price only under a new version name |
| Capability evidence | `ai.model_capability` (view) | Derived from evaluations |
| Prompt, route | `ai.prompt`, `ai.route` | New versions only |
| Evaluation, spend | `ai.evaluation`, `ai.evaluation_spend` | Append only |
| Workspace policy | `app.ai_policy` | By an administrator with a second factor |
| Task (logical invocation) | `app.ai_task` | queued, running, succeeded, failed, denied |
| Attempt (physical request) | `app.ai_attempt` | Written before sending, settled once |
| Proposal | `app.ai_proposal` | Decided once by a person |
| Record | `app.ai_event` | Hash chain |
