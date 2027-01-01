# Phase 23: previous phase dependencies

"Exercised" means the Phase 23 database suite ran it against PostgreSQL. "Read" means code was inspected only.
Phases 0 to 4 and 9 to 14 were not re-verified.

| Phase | Contract used | Status | Note |
|---|---|---|---|
| 5 tenancy | row security, `app.current_tenant()` | exercised | RLS suite 47/47, tenant registry suite 51/51 |
| 6 identity | `app.require`, roles, second factor | exercised | |
| 7 persistence | ordered migrations | exercised | data integrity suite stopped before finishing |
| 8 events | `app.event`, `events.event_type` | exercised | nothing consumes configuration events |
| 15 policy | `documentProblems`, `createDraft` | exercised | |
| 16 authorization | decision, request, vote, grant, consume | exercised | first resource type that is not an action |
| 17 workflow | `defineWorkflow`, `startWorkflow`, `next` | exercised | the worker did not advance a published run |
| 18 execution | `ai.operation_type` | read | no operation was sent |
| 19 evidence | producer and intake | exercised | chaining not exercised |
| 20 support | `saveSla` | exercised | migration repaired |
| 21 workspace | none | not integrated | |
| 22 integration | none | not integrated | no node calls a connector |
