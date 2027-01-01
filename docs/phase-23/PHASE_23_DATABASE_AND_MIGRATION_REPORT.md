# Phase 23: database and migration

`libs/configuration/sql/001_configuration.sql` (expand, forward-only): three tables, guard functions, two Phase 16
operations, three permissions, two roles, four event types, one evidence producer, a trigger on
`app.workflow_definition`, and a replacement of `app.authz_resource_exists`.

Also repaired: `libs/ledger/sql/001` and `libs/support/sql/001`, which could not apply.
It applied in a throwaway cluster from the full manifest. **Added after that run and unverified:** two count
policies and two column grants for `mr_maintenance`.
The data integrity suite (reference schema, data dictionary) was stopped before finishing and may need entries for
the new tables. Nothing was applied to a persistent database.
