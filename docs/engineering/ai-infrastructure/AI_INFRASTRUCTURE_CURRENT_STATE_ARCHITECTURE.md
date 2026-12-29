# Architecture

Written 2026-12-22 by the implementing agent. Not independently reviewed.

## Before
ingest -> PostgreSQL <- worker (relay, retention) ; console -> PostgreSQL.

## After
| Part | Where |
|---|---|
| Contract, rules, routing, validation, tool gateway, resilience | `modules/ai-runtime/domain` |
| OpenAI, Anthropic, Gemini adapters | `modules/ai-runtime/adapters/providers.ts` |
| Task runner, tenant views, evaluation | `modules/ai-runtime/application` |
| Tables, budget, approval and ledger enforcement | `libs/ai-runtime/sql/001_ai_runtime.sql` |
| Content login (BC-03) | `libs/interaction/sql/004_content_reader.sql` |
| Queueing consumer and runner | `apps/worker/consumers.ts`, `apps/worker/ai.ts` |
| Operator commands | `apps/ai-admin/cli.ts` |
| Tenant screen | `apps/console` (AI) |

One deployable system; no new service. `ai-runtime` depends on no other module; the worker joins it to `interaction`.

Flow: message -> `interaction.received` -> queued task -> (outside any transaction) redact, choose model, reserve budget, call, validate -> proposal -> a person approves or rejects. Approval changes nothing else: no operation exists for it to trigger.
