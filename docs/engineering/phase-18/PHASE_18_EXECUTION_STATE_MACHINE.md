# State machine

| Mandate state | Here |
| --- | --- |
| RECEIVED, VALIDATING | One insert transaction; not separately visible |
| REJECTED | `denied`, `rejected` |
| AUTHORIZATION_PENDING | `approved` without a Phase 16 grant, where enforced |
| APPROVAL_PENDING / READY | `awaiting_approval` / `approved` |
| DISPATCHING | `executing` (and `retrying` between attempts) |
| PROVIDER_ACCEPTED, VERIFICATION_PENDING, OUTCOME_PENDING | `accepted` |
| VERIFIED_SUCCEEDED / FAILED | `succeeded` / `failed` with evidence `verified` |
| OUTCOME_UNKNOWN, RECONCILIATION_REQUIRED | `unknown` |
| RECONCILING | No separate state: the person or lookup is working on `unknown` |
| RECONCILED_* | `succeeded` / `failed` with evidence `attested` or `verified` |
| COMPENSATION_* | A separate workflow run with its own actions (Phase 17) |
| MANUAL_INTERVENTION_REQUIRED | `unknown` past its window, or disputed |
| CANCELLED / EXPIRED | `cancelled` (only before anything left) / `expired` |

New moves: `executing → accepted` (verification configured); `accepted → succeeded | failed` (only with matching evidence); `accepted → unknown` (window or checks used up, or a person stops checking); `unknown → succeeded | failed` also by evidence. A settled outcome is never changed by later evidence; it is marked disputed.

Retry: only `retrying`, only idempotent endpoints. `accepted` is never sent again. Every move publishes `operation.state_changed` and is in the audit record.
