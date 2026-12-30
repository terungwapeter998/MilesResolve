# Phase 13 — Language and technology decision

| Question | Decision | Why | Rejected |
|---|---|---|---|
| Language | TypeScript, as the rest | Typed contracts; no second runtime | Python or Go service: no measured need |
| Agent framework | None; a small runtime of our own | Authorization, limits and state must be ours; plan-then-execute is little code | Framework loops choose tools after reading results, the path injection uses |
| Schema validation | A small local validator | Needs only strings with limits, IDs and closed objects | New runtime dependency |
| Tool registry | Code, frozen at start | A tool is reviewed code; a database row cannot add one | Runtime registration |
| Isolation | None | No tool runs untrusted code, files or URLs | Sandbox or container |
| Background execution | The existing worker | It already holds provider keys and claims tasks | New service or broker |
| Persistence | PostgreSQL with RLS | Existing | New store |
| Streaming | None | Nothing needs it | |
| Telemetry | Existing structured log and metrics | Existing | |
| Tests | `node:test` and the database suite runners | Existing | |

Revisit if a tool needs untrusted code execution (isolation), or a task truly cannot be planned before its first result (replanning, bounded).
