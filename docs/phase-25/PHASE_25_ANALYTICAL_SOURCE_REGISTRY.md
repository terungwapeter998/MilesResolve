# Phase 25: source registry

The registry is `SOURCES` in `modules/analytics/infrastructure/projection.ts`. All are the system of record in this
database, read by the worker.

| Fact kind | Tables | Owner | Late changes older than 35 days |
|---|---|---|---|
| case | support_case, case_resolution, operation, category, queue, connection | support | picked up by update time |
| action | operation | execution | picked up |
| ai_attempt | ai_attempt, ai_task | ai-runtime | picked up by attempt time only |
| ai_review | ai_proposal | ai-runtime | see projection |
| workflow | workflow_run | workflow | picked up |
| workflow_step | workflow_history, workflow_run | workflow | picked up while the run is recent |
| policy | policy_decision | policy | not picked up |
| agent | agent_run | agent-runtime | see projection |
| sync | integration_sync, installation | integration | see projection |
| message | inbound_receipt, inbound_connection | interaction | not picked up |
| continuity | continuity_decision | continuity | decisions are not edited |
| approval | operation_approval, approval, action, workflow_approval, workflow_history | approval | decisions are not edited |
| evaluation | eval_run, latest eval_report | evaluation | picked up while unfinished or recent |
| workload | support_case, support_queue | support | snapshot: kept as seen, never rebuilt |
| assignment | case_history | support | history is not edited |

Hand entered, not projected: costs (`analytics_cost`) and effort assumptions (`analytics_baseline`).

Not sources: events, the evidence ledger, workspace activity, configuration versions, provider invoices, infrastructure
metrics, customer surveys (none exist).
