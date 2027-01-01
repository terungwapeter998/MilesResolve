# Data flows and residency

| Data | Goes to | Held by region controls? |
|---|---|---|
| Database rows, queues, events, workflow state | the cell's database | yes, by the cell (unverified location) |
| Chat attachments, search data | the cell's database | yes, by the cell |
| AI requests | the model provider | model's declared region checked against the profile |
| Webhooks | addresses the workspace registers | on or off per profile; destination country not checked |
| Outbound actions, connectors, message channels | receiving systems | **no** |
| Billing notices, payment providers | gateway, Paystack, Stripe | **no** |
| Backups and journals | wherever the operator puts them | **no** |
| Logs and metrics | the cell's monitoring | content-free by design; location unverified |
| Support and operator access | anyone with operator credentials, from anywhere | **no** |
| Evidence anchors and exports | local volume, downloads | **no** |

Retention, encryption and ownership per class are as in the Phase 26 inventory. No row here is independently verified.
