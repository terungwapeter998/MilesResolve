# States

| From | To |
| --- | --- |
| new | open, cancelled |
| open, in_progress, waiting_customer, waiting_internal, waiting_external | each other, resolution_proposed, cancelled |
| resolution_proposed | resolved, in_progress, open |
| resolved | closed, open (reopen) |
| closed | open (reopen) |
| cancelled | none |

Conditions: in_progress needs an owner; resolution_proposed a proposal; resolved an accepted resolution and any required confirmed action; closed also the customer told or confirming where required, and no open risk escalation; cancelled a reason (duplicate, merged, invalid, no_response), by a manager if flagged.

Triaged, queued, assigned, escalated, pending approval and pending verification are not states: they are attributes or records that coexist with any of these. Guard: `support.case_guard`. Updates name a version; a stale one changes nothing.
