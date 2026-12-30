# Phase 13 — API and internal contracts

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

| Method and path | Needs | Does |
|---|---|---|
| POST `/api/ai/tasks` `{task:"agent_reply",receiptId}` | `ai.use` | Ask for a run |
| GET `/api/agent/runs` | `ai.read` | Recent runs and steps |
| GET `/api/agent/runs/:id/trace` | `ai.read` | One run's records |
| POST `/api/agent/runs/:id/cancel` | `ai.use` | Stop |
| GET `/api/agent/operations` | `ai.read` | Counts, failures, definitions |
| GET `/api/agent/handoffs` | `ai.read` | Open handoffs |
| POST `/api/agent/handoffs/:id/claim`, `/resolve` | `ai.review` | Work one |
| GET, POST `/api/agent/policy` | `ai.read`, `ai.administer` | Workspace switches and limits |

Internal: `execute(purpose, ports, {definition})`; `Ports` is the whole boundary. Event `agent.run_finished.v1`.

Errors are short codes: `plan_*`, `permission`, `tool_disabled`, `tool_failed`, `bad_output`, `outcome_unknown`,
`already_started`, `state_conflict`, `deadline`, `cancelled`, `agent_disabled`, `agent_busy`, `agent_rate_limit`,
`no_requester`, `interrupted`, plus gateway codes. None retries automatically. The brief's longer taxonomy is not reproduced.
API paths are not versioned, as elsewhere in the console.
