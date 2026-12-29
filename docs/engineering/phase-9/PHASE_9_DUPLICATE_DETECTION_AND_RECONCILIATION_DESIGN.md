# Duplicates and reconciliation

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

Detection: at resolution, when another customer shares an address or number, or identifiers conflict. One row per pair (`customer_a < customer_b`), so it is not raised twice. There is no batch scan of existing data.
States: `open`, `rejected` (reopenable), `merged`, `superseded`. A person with `customer.merge` and a second factor judges, with a reason.
`compare(a, b)` shows both records with masked values, the kinds that match, what blocks a merge and how much would move. It is a module function; **there is no screen or HTTP interface**.
A rejected pair can still be merged later by an authorised person; rejection is a judgement, not a lock.
No automatic path exists from a candidate to a merge.
