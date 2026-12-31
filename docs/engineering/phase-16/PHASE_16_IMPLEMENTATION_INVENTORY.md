# Inventory

New: `libs/authorization/sql/001_authorization_control.sql`; `modules/authorization/{domain/{risk,fingerprint,engine}.ts, infrastructure/store.ts, api/index.ts}`; `apps/console/authorization-routes.ts`; `apps/console/public/authorization-views.js`.

Changed: `modules/execution/infrastructure/operations.ts` (claim passes over unreleased actions); `apps/console/{api.ts, public/index.html}`; `apps/worker/main.ts`; `deploy/alerts.yml`; permissions and parity test; migration manifest, suite list, module map, data ownership.

Not built: per-operation step-up and authentication age; enforcement beyond external actions; approval chains and approver roles; retention of authorization records; Phase 14 cases; operator commands; agent tool; tests.
