# Phase 24: events (Phase 8, version 1, producer `continuity`, classification internal, tenant-scoped)

| Type | Aggregate | Data |
|---|---|---|
| `conversation.message_associated` | conversation | conversationId, receiptId, outcome, evidence, ruleVersion |
| `conversation.handoff_completed` | conversation | conversationId, handoffId, receiptId |
| `conversation.handling_changed` | conversation | conversationId, handling, epoch |

Written in the transaction of the change. Correlation id is the decision or handoff. No consumer subscribes. No JSON
schema files or compatibility lock entries were added for them.
