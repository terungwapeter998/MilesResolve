# Canonical customer model

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

`app.customer_entity`: tenant, id, kind (`individual`, `organisation`), state (`active`, `merged`, `erased`), `merged_into`, `created_via`, version, timestamps.
One table with a kind, not two aggregates: the two differ only in which facts and relationships apply.

- Contact details are identifiers or facts, never the identity.
- `active` to `merged` (reversible) or `erased` (final). State changes only through merge, reversal or erasure.
- "Unknown customer" is not a state: an interaction simply has no customer.
- Relationships (`app.customer_relationship`): authorised, billing, shipping contact, representative, owner; person to organisation only; a person records them. They grant **no authority to act**.
