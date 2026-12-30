# Phase 13 — Agent and tool execution paths

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

**Before this phase:** no agent. Provider adapters parsed tool calls; no application code read them. An unused tool list in
`ai-runtime` has been removed, so `modules/agent-runtime` is the only tool registry.

| Path | Entry | Caller and tenant | What it can change | Control |
|---|---|---|---|---|
| Agent run | Console `POST /api/ai/tasks` (`agent_reply`) | A person with `ai.use`; tenant from token | One pending draft | Broker, database guards |
| `customer.context.read` | Broker only | Requester's token | Writes an access record | `customer.read` |
| `knowledge.search` | Broker only | Requester's token | Writes a retrieval record | `knowledge.read` |
| `reply.propose` | Broker only | System token | Inserts a draft | `ai.use`, draft fence |
| Single model tasks (triage, drafts, interpretation) | Worker | System token | Proposals, interpretations | Phase 12; no tools |

No path sends a message, changes an order, account or money, runs a shell or SQL from model output, or fetches a
model-supplied address. Model requests carry no tool definitions: the plan is structured output, so a provider-side tool call
is never produced or acted on.
