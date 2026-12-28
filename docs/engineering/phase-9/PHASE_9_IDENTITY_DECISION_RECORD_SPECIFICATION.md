# Decision records

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

`app.identity_decision`: evidence, outcome, ruleset version, customer, candidates, reason codes, `corrects_id`, actor (taken from the token, null for the worker), time. Immutable.
Merges, reversals and erasures are their own records (`customer_merge`, `customer_erasure`) with actor and reason.
To reconstruct: decision, evidence, source, the identifiers' history and the ruleset at that version. **Limit:** the candidates' identifier values at decision time are not snapshotted; later erasure removes values. `corrects_id` has no operation that writes it yet. The permission check is enforced but not recorded on the row.
