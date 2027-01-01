# Phase 23: approval

| Risk (database) | When | Phase 16 operation | Approvers |
|---|---|---|---|
| 4 critical | money or account action with no approval step, or fewer approval steps than production | `configuration.publish_critical` | 2 |
| 3 high | any action | `configuration.publish` | 1 |
| 2 moderate | otherwise | `configuration.publish` | 1 |

Each production publication and rollback needs a grant for that version, consumed in the same transaction.
Phase 16 refuses the requester; the deployment guard also refuses any editor or submitter. Expiry, rejection,
revocation and single use are Phase 16's. Testing and staging need no approval.
Limitation: weakening is measured by counting approval steps. Moving an approval after an action is detected only
if the action is left with none.
