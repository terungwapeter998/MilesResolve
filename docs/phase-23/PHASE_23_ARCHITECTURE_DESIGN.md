# Phase 23: architecture

| Plane | Realised as |
|---|---|
| Authoring | console screen and `/api/configurations` |
| Governance | version states and database guards; approval by Phase 16 |
| Publication | one transaction: grant, deployment row, write into the owner |
| Execution | unchanged owners: Phases 15, 17, 18, 20 |
| Evidence | Phase 19 producer `configuration.deployment` |

`modules/configuration` imports no other module. `apps/console/configuration-routes.ts` supplies a `Host` with the
catalogue, Phase 17's `next` and the calls that write into other subsystems, so their permissions still apply.

Publication: consume grant, insert `config_deployment` (the guard checks grant, order and staleness; triggers write
the event and evidence), then `defineWorkflow`, `saveSla` or `createDraft`. A failure rolls all of it back (C-49).

## Disagreements recorded
- Own approval table or Phase 16: a local table is simpler, but a second authority was prohibited and Phase 16
  already gives expiry, revocation and single use. Cost: approvers act on another screen.
- Push distribution or read-through: no consumer caches configuration, so owners read their own tables.
- Active-version table or append-only deployments: deployments only, so "active" cannot disagree with history.

## Trust boundary
The database computes digest, version, author and risk. It accepts the compiled steps and the validation report
from the application, so a compromised application could submit steps that differ from the drawing. Phase 17's
step validator still applies.
