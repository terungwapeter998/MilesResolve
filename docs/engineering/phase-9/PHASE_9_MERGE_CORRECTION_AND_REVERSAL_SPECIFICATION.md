# Merge, correction and reversal

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

A merge is an insert into `app.customer_merge`. The database checks: a person with `customer.merge` and second factor; both active, same tenant and kind; no two different identifiers from one provider. Both rows are locked in id order. All moves happen in the same transaction; nothing else can change an owner.

| Dependent | Policy |
|---|---|
| identifiers (live) | move; a value the survivor already has stays on the source |
| current facts, open relationships, interaction links | move |
| superseded facts, decisions, access records, ended relationships | stay |
| source customer | kept, `merged`, points at the survivor |
| conversations, cases, orders | do not exist yet; each must declare its policy before it is built |

**Reversal** gives back exactly what the merge record lists, and only if neither record was later merged or erased. **It cannot divide what arrived after the merge**: that stays on the survivor and must be reassigned by hand, and there is no operation for that yet. Superseding done during the merged period is not undone. External systems are not notified beyond the event.
Correction of a fact is a new fact that supersedes; of an identifier, unlink and record again.

## Reassignment after a reversal
This replaces the statement above that no operation exists. A person with `customer.merge` can move to the source what reached the survivor between the merge and its reversal and is still there: identifiers, current facts, open relationships and message links. The database refuses anything else. Each move is an immutable `customer_reassignment` record with a reason. Superseding done while merged is still not undone, and a reassignment is itself not reversible by an operation.
