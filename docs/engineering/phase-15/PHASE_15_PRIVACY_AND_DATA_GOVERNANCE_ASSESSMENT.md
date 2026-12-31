# Phase 15 — Privacy

| Data | Where | Handling |
| --- | --- | --- |
| Fact values | `decision_record.facts` | only facts some policy declares; emptied when the message is erased |
| Subject and context | `decision_record` | identifiers and codes; kept |
| Trace | `decision_record.trace` | rule ids and fact names, no values |
| Policy text and test cases | version tables | must be synthetic; nothing enforces it |

## Gaps

- Decisions are removed by age only once an operator sets the `decisions` retention period; it is off by default.
- Customer erasure empties the facts of decisions whose subject is `customer` with that id, or whose message is linked to
  them. It misses decisions about them under another subject type without a `receiptId`.
- A message under legal hold keeps the facts of its decisions.
- Customer data export does not include decisions.
- A caller can put personal data in a subject id or context value, which erasure keeps.

Until reviewed, pass a `receiptId` for message-derived facts, use subject type `customer` for decisions about a customer,
and keep names and contact details out of facts and subject ids.
