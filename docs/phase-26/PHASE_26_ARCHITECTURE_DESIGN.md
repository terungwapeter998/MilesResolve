# Phase 26: architecture

One module in the existing modular monolith, `modules/governance`, with its own tables. No new service, queue, workflow
engine, authorization engine or evidence ledger.

| Part | Where |
|---|---|
| Tables, guards, enforcement | `libs/governance/sql/001_governance.sql` |
| Inventory and register rules | `modules/governance/domain/` |
| Reads and writes | `modules/governance/infrastructure/store.ts` |
| HTTP routes | `apps/console/governance-routes.ts` |
| Screens | `apps/console/public/governance-views.js` |
| Operator commands | `lifecycle-journal`, `lifecycle-replay` in `apps/operator/cli.ts` |
| Gauge and alert | `mr_governance_findings`, `PrivacyObligationOverdue` |

## Records and enforcement
- **Records** say what was decided: registers, consent, requests, incidents, evidence, reviews. Most change nothing else.
- **Enforcement** is a small set of database triggers over other modules' tables: holds refuse erasure and skip expiry; a
  restriction stops model calls and reply sends; with enforcement on, unapproved AI providers and connectors are refused.

Enforcement is in the database so that no application path can skip it, including ones written later.

## Dependencies
The module imports no other module. The console composes it with the customer module for erasure. Its reads of other
modules' tables are listed in `tools/ci/check_sql_ownership.py`.

## Failure behaviour
A failing disclosure check fails the model attempt. A restricted send is recorded as denied, not retried. A held row is left
alone by expiry. If the migration is absent, only the governance screens fail.
