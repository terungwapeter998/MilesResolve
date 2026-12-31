# Phase 16 repository forensic assessment

Assessed by reading source at commit 67f3d8d on branch `phase-11-knowledge`. No tests or builds were run: the owner asked for code only.

## Already present, and reused
| Capability | Where |
| --- | --- |
| Roles and permissions, deny by default | `libs/identity/sql/001`, `app.decide` |
| Step-up: sensitive permissions need a second factor | `libs/identity/sql/003` |
| Operator grants, break-glass, platform roles | `libs/identity/sql/002`, `003` |
| Agent delegation, at most one hour | `app.delegation` |
| Service credentials, identity event log, revocation locks | `libs/identity/sql/006` |
| Approvals bound to an action's payload and endpoint | `libs/approval/sql/002` |
| Action states, idempotent sending, verification | `libs/execution/sql/002` |
| Business decisions with policy versions | `libs/policy/sql/003` |

## Missing before Phase 16
An operation registry with risk levels; recorded authorization decisions; approval requests for operations other than actions; single-use operation-bound grants; a way to require an authorization at the moment of sending.
