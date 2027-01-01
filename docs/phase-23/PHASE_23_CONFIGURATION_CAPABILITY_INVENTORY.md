# Phase 23: configuration capability inventory

| Capability | State | Where |
|---|---|---|
| Workflow authoring, visual and by import | built, screen never rendered | `apps/console/public/configuration-views.js` |
| Service-level targets | built | `modules/configuration/domain/kinds.ts` |
| Policy parameters (return window, refund review threshold) | built | `domain/kinds.ts` |
| Versions, drafts, concurrency check | built | `libs/configuration/sql/001_configuration.sql` |
| Validation, simulation, saved tests | built | `domain/workflow.ts` |
| Semantic diff | built | `domain/diff.ts` |
| Promotion, publication, rollback, suspension | built | SQL guards, `infrastructure/store.ts` |
| Platform templates (5) | built | `domain/templates.ts` |
| Export and import | built | routes and screen |
| Queues, routing, calendars, message templates, knowledge selection, connectors | not built | remain in their own screens |
| Tenant templates, inheritance | not built | |
| Stored dependency graph and "used by" view | not built | dependencies are checked, not stored |
| AI-assisted authoring | not built | |
