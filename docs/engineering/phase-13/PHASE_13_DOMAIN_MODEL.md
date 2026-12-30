# Phase 13 — Domain model

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

| Concept | Stored as | Identity | Notes |
|---|---|---|---|
| Agent definition | `ai.agent` | name | Active version and on/off |
| Definition version | `ai.agent_version` | name, version | Immutable: tools, steps, time |
| Task | `app.ai_task` (`agent_reply`) | task id | Queue, requester, correlation |
| Run | `app.agent_run` | task id | One run per task; no content |
| Plan | Not stored | | Model output, checked, used at once |
| Step and invocation | `app.agent_step` | run, step number | Intent before, outcome after |
| Physical model attempt | `app.ai_attempt` | attempt id | Phase 12 |
| Source used | `app.agent_run_source` | run, document version | Gates approval |
| Draft | `app.ai_proposal` | proposal id | A person decides |
| Handoff | `app.agent_handoff` | run | open, claimed, resolved |
| Workspace settings | `app.agent_policy` | tenant | Switches and limits |
| Platform switch | `ai.tool_block` | tool | Blocked or retired |
| Tool | Code | id, version | Cannot be added at run time |

Left out on purpose: run memory (nothing outlives a run), a separate attempt table for tools (no tool is retried), approval
records (Phase 16), a stored plan (the steps record what ran; a plan refused whole leaves only its reason).
