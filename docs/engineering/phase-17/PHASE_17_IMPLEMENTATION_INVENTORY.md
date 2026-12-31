# Inventory

New: migrations `002_durable_orchestration` and `003_branching_events_moves`; event contract `workflow.run_finished` v1. Changed: `modules/workflow/{domain/next.ts, infrastructure/store.ts, api/index.ts}`; `apps/worker/{operations.ts, main.ts}`; `apps/console/{operation-routes.ts, public/operation-views.js}`; `modules/execution/infrastructure/operations.ts`; permissions and parity test; alerts, manifest, suite list, contract lock, data ownership.

Not built: child workflows; actions in parallel; recurring schedules; failure classification; retention; task assignment and escalation; tracing; operator commands; tests.
