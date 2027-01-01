# Phase 23: schema specification

Schema version 1 (`domain/schema.ts`). Field types: bounded integer, boolean, text with length and pattern, choice,
reference (operation, decision type, event type), bounded list. Unknown fields are refused.

| Kind | Document |
|---|---|
| workflow | `{ nodes, edges, start, tests }` |
| sla_targets | `{ targets: [1..4] }` |
| policy_parameters | `{ template, parameters }` |

Cross-field rules: a parallel step waits for 2 to 8 things; one target per priority; first response no later than
resolution. Limits: 64 KiB (database), 40 nodes, 60 edges, 50 tests, 20 compiled steps.
Each version records its schema version. Only version 1 exists; no migration or deprecation path is written.
