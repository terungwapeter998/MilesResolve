# Phase 13 — Architecture and module boundaries

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

Modular monolith, unchanged. `modules/agent-runtime` imports no other module (`module-map.json`, `check:arch`).

| Layer | Holds |
|---|---|
| `domain/tools.ts` | Catalogue, argument and output checks |
| `domain/run.ts` | States, ceilings, definition, plan validation |
| `application/execute.ts` | Plan, validate, broker, draft; all effects through ports |
| `infrastructure/store.ts` | SQL for runs, steps, handoffs, settings, operations |
| `api/index.ts` | The only entry point |

`apps/worker/agent.ts` supplies the ports from the customer, knowledge, AI and identity modules. `apps/console` exposes people's
operations. `apps/ai-admin` holds platform operations.

Ownership: the agent runtime owns runs, steps, handoffs, agent settings and definitions. It does not own customers, knowledge,
model requests, drafts (`ai-runtime` stores them) or permissions.
