# Phase 26: data-subject requests

Kinds: access, rectification, erasure, restriction, objection, portability, consent withdrawal, information.

`received → verified → in_review → approved → executing → closed | partially_fulfilled`; or rejected or withdrawn.

- A person enters the due date and its basis.
- Verification needs the customer and a note of how identity and authority were checked.
- The approver is neither who took it in nor who verified it.
- Execution creates one step per system; step status is pending, verified, attested, blocked_hold, awaiting_external or
  not_applicable.
- Closing needs every step verified, attested or not applicable.

| Work | How |
|---|---|
| Discovery | counts of identifiers, facts, messages, model output and cases, including merged records |
| Access and portability | JSON of identifiers, facts, messages, cases and consents, 500 of each; marked unreviewed for other people's data |
| Rectification | on the owning screens, then attested |
| Erasure of the customer record | Phase 9 function, needs `customer.erase`; content follows by the existing purge |
| Cases, ledger, suppliers, connected systems, backups | by a person, then attested |

Verified is possible only for: records, messages and model output gone (erasure), a restriction on record, no consent still
given. Not built: customer-facing intake, automatic delivery, deadline calculation.

## Asking another system to erase
From an erasure being carried out, name the system and the person's reference there. This creates a
`privacy.erasure_request` action: someone else approves it, and it is sent signed to the workspace's one configured
endpoint. Before use: an operator enables the type, and the workspace sets the endpoint and the rule.

A request cannot be closed while the latest request to any system is unfinished. One that failed or was refused needs the
connected-systems step attested with what was done instead. "Succeeded" may mean only acknowledged: read the evidence level.
Which systems to ask is a person's judgement; nothing asks them automatically.
