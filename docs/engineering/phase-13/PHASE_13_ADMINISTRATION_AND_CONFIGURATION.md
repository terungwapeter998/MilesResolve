# Phase 13 — Administration

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

| Who | Where | Can |
|---|---|---|
| Platform operator | `apps/ai-admin` | Definition versions, activate or disable an agent, block or retire tools, models, prompts, routes |
| Workspace administrator | Console, AI page | Agents on or off, tools off, limits, AI policy and budget |
| Reviewer | Console | Drafts, handoffs |
| Member with `ai.use` | Console | Ask for and stop runs |

Editing definitions in the console is deliberately absent. Commands are in `deploy/README.md`.
