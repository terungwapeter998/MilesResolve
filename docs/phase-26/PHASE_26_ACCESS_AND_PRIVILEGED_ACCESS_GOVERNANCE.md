# Phase 26: access governance

| Permission | Allows | Step-up |
|---|---|---|
| `privacy.read` | see records | no |
| `privacy.manage` | record and handle | yes |
| `privacy.approve` | approve another's work | yes |
| `privacy.export` | take data or evidence out | yes |

All four go to tenant administrators, so second-person steps need **two** of them.

Access review: a snapshot of active role assignments; keep or revoke, once, never one's own. Revoking is done on the access
screens and stays a finding until done. Not reviewed: service credentials, delegations, platform operators, emergency grants.

Governance gives operators no way to read tenant content. Reading and exporting here are not logged.
