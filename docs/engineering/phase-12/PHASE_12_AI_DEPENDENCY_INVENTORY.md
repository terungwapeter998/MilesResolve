# Phase 12 AI dependency inventory

Searched all tracked source, SQL, JSON, YAML and Dockerfiles for provider names, SDKs, hosts, embedding and reranking APIs
and `MR_AI_` variables. No provider SDK is a dependency. No embedding, reranking, image or audio model is used.

## Invocation paths

| Path | Caller | Records usage and cost | Tenant data sent |
|---|---|---|---|
| `runNext` → adapter `generate` | `apps/worker/ai.ts` | yes, `ai_attempt` | redacted message; for `cited_reply` also published customer passages |
| `evaluate` → adapter `generate` | `apps/ai-admin/cli.ts` | no (F8) | synthetic datasets only |

There are no others. `createProvider` is imported only by those two applications.

## Per provider

| | OpenAI | Anthropic | Gemini |
|---|---|---|---|
| Host | api.openai.com/v1/responses | api.anthropic.com/v1/messages | generativelanguage.googleapis.com |
| Authentication | bearer header | `x-api-key` header | `x-goog-api-key` header |
| Retention asked for | `store: false` | contract setting | `store: false` |
| Real request ever made | no | no | no |

Credentials: files named by `MR_AI_<PROVIDER>_KEY_FILE`, read once at worker start. Rotation needs a restart. The database
never holds a key. Models come from `modules/ai-runtime/config/models.example.json` or an operator's file.

Timeout: per model, 1–120 s. Retry: two tries per model, up to five models. Errors: ten fixed categories; provider messages
are discarded. Tests: `modules/ai-runtime/test/`, `security/tests/rls/run_ai_tests.py`, `apps/test/log-canary.test.ts`.

## Persistence, cost and logging locations

`ai.model|prompt|route|evaluation|change` (platform), `app.ai_policy|ai_task|ai_attempt|ai_proposal|ai_event` (tenant, forced
row security). Cost: `ai_attempt.reserved_micros` and `cost_micros`. Logs: `ai.request` (provider, code), `ai.task_failed`,
`ai.run_failed`; no content.
