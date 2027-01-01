# Inventory

No capability is VERIFIED: nothing was run.

| Capability | Phase | Where | Status | Consequence |
| --- | --- | --- | --- | --- |
| Tenant token, row security | 5 | `libs/tenant-context` | implemented, unverified | reused |
| Permissions | 6 | `modules/identity-access` | implemented, unverified | one added |
| Names of people | 6 | none | missing | added in workspace |
| Customer context | 9 | `/api/customers/:id/context` | implemented, unverified | linked from case |
| Interpretation | 10 | `modules/interpretation` | implemented, unverified | shown as model reading |
| Knowledge | 11 | `/api/knowledge/search` | implemented, unverified | reused |
| Drafts and review | 12 | `/api/ai/*` | implemented, unverified | reused |
| Agent handoffs | 13 | agent screen | implemented, unverified | not merged with cases |
| AI evaluation feedback | 14 | evaluation module | partial | feedback not sent to it |
| Policy, approval | 15, 16 | action path | implemented, unverified | shown, not repeated |
| Workflows | 17 | workflow module | implemented, unverified | linked only |
| Actions | 18 | execution module | implemented, unverified | replies |
| Evidence | 19 | ledger | implemented, unverified | triggers added |
| Cases | 20 | support module | implemented, unverified | the base; extended |
| Entitlements | any | none | missing | not built |
| Realtime push | 8 | events are server side | missing | polling |
