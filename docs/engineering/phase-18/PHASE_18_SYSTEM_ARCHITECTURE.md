# System architecture

| Part | Where |
| --- | --- |
| Intake | `requestOperation` (console route, workflow runner); permissions and arguments checked by the database |
| Contract registry | `ai.operation_type`: closed argument lists, added by migration |
| Adapter registry and runtime | `ai.execution_adapter`; `modules/execution/infrastructure/adapters.ts` |
| Dispatch | `apps/worker/operations.ts`: claim, commit, send, record |
| Verification and recovery | `apps/worker/verification.ts`: callbacks, lookups, expiry to unknown |
| Callback intake | `apps/ingest/callbacks.ts` |
| Operator view | Console, Actions |

Ownership: Phase 15 and the workspace rule decide, 16 authorizes, 17 coordinates, 18 sends and verifies, 19 will keep the ledger.
