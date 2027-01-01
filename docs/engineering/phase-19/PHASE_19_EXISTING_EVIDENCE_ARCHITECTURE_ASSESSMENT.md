# What existed

| Mechanism | Holds | Weakness for evidence |
| --- | --- | --- |
| Domain history tables | Attempts, approvals, decisions, history | Editable by a database owner without trace |
| `app.event` | Domain events | Delivery mechanism; published by some domains only |
| `app.security_event`, `identity.admin_change` | Security and operator changes | No chain, no external check |
| Logs and metrics | Telemetry | Not durable evidence |

They remain the authority for their facts. The ledger adds integrity, provenance and reconstruction; it replaces none of them.
