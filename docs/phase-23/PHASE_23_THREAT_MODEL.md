# Phase 23: threat model

| Threat | Control | Test | Residual |
|---|---|---|---|
| Cross-tenant read or write | forced row security | C-57 | |
| Self-approval | Phase 16 and deployment guard | C-51 | two colluding people |
| Changing approved content | immutability, digest in approval | C-42, C-43 | database superuser |
| Replaying or borrowing a grant | single use, version-bound | C-53 | |
| Stale publication | `replaces`, advisory lock | C-52 | |
| Skipping review | promotion order, rollback rule | C-45, C-54 | staging is a record only |
| Removing an approval step | risk 4, two approvers | C-55 | reordering is not measured |
| Code injection | closed registry, typed fields | C-09 to C-14, C-60 | |
| Gaining target permissions | owner functions check their own | C-49 | |
| Editing around governance | workflow name guard | C-48 | SLA and policies stay directly editable |
| Compromised console | grants, guards | C-46 | can forge compiled steps and reports |
| Stored script in titles | text-only DOM writes, content policy | none | screen never rendered |
| Flooding | size quotas | C-21 to C-25 | no route rate limit |

No independent threat review has taken place.
