# Control matrix

| Control | Enforced by | Verified |
| --- | --- | --- |
| Outcome only from evidence or a person | `h_verification` | No |
| Request immutable | `guard`, `h_verification` | No |
| Requester still permitted | `h_verification` | No |
| Approvals bound to content | `guard` | No |
| Callback authenticity | `callbacks.ts` | No |
| Outbound restrictions | `deliver.ts` | No |
| Tenant isolation | RLS | No |
| Attempt fencing | `finishOperation` | No |
| Breaker reset needs `action.approve` | `operation_health_guard` | No |
