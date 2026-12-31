# Phase 15 — Privacy

| Data | Where | Handling |
| --- | --- | --- |
| Fact values | `decision_record.facts` | only facts some policy declares; emptied when the message is erased |
| Subject and context | `decision_record` | identifiers and codes; kept |
| Trace | `decision_record.trace` | rule ids and fact names, no values |
| Policy text and test cases | version tables | must be synthetic; nothing enforces it |

## Gaps

- **No retention period for decision records.** They are never deleted.
- **Customer erasure does not reach decisions** made without a `receiptId`, or about a customer as subject. Only message
  erasure empties facts.
- Customer data export does not include decisions.
- A caller can put personal data in a subject id or context value.

These need an owner decision before real personal data is used. Until then, pass a `receiptId` for message-derived facts
and keep names and contact details out of facts and subject ids.
