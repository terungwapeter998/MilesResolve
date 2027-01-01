# Meter catalogue (all version 1)

| Meter | Source | Billable outcome | Not counted |
|---|---|---|---|
| messages_received | inbound_receipt insert | stored message | rejected or duplicate requests |
| messages_sent | operation `support.message_send` → succeeded | confirmed | failed, unknown, retries |
| ai_tasks | ai_task → succeeded | one per task and message | failed, denied, retries |
| ai_input/output_tokens | ai_attempt gains outcome | measured only, retries included | — |
| workflow_runs | run → succeeded | completed | scheduled, failed, cancelled |

Seats and connectors are live counts, not metered, so they carry no overage charge. Storage is not measured. Definitions have no effective or expiry dates and no stored retention class.
