# Phase 23: dependencies

| Reference | Must be | Checked against |
|---|---|---|
| action and compensation operation | registered and switched on | `ai.operation_type` |
| decision type | backed by a published policy | Phase 15 versions |
| event type | registered | `events.event_type` |

Checked at validation, submission, publication and rollback (C-16, C-56). Policy and service-level configurations
have no references.
Not implemented: a stored dependency graph, "what uses this", and notice when a dependency is withdrawn after
publication. A published workflow keeps its definition; Phase 18 rules still apply when it acts.
