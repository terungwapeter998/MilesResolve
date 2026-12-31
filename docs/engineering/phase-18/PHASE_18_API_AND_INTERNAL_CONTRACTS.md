# Console API

Signed-in callers; the database checks the permission; tenant and actor come from the session.

| Route | Needs |
| --- | --- |
| `POST /api/operations` (`requestKey` optional) | `action.request` |
| `GET /api/operations`, `/work`, `/<id>`, `/<id>/evidence` | `action.read` |
| `POST /api/operations/<id>/check`, `/stop-checking` | `action.approve` |
| `POST /api/operations/destinations/reset` | `action.approve` |
| approve, reject, revoke, cancel, reconcile, verify, erase | as before |

Operator CLI: `set-operation-endpoint`, then `set-operation-verification`. Internal: `requestOperation`, `claimOperation`, `finishOperation(id, verdict, attempt)`, `applyReport`, `claimCheck`. A requested retry of a failed action is a new request with new approval; there is no "resend".
