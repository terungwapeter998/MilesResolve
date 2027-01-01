# Health

| Kind | Where | Checks |
|---|---|---|
| Liveness | `/healthz` | process answers; in the worker, no loop is overdue (10 or 15 minutes) |
| Readiness | `/readyz` | database answers; the worker also reads a Phase 27 table, so an old schema fails |
| Dependency | metrics and alerts | AI, receivers, connectors, ledger, backlog. Never in health endpoints |
| Business capability | alerts | messages placed, actions sent and confirmed, service levels swept, evidence sealed |
| Configuration | start-up | `checkConfig`, OIDC client validation |

Gaps: other processes do not check schema; the ledger and console do not report loop heartbeats.
