# Identifiers and namespaces

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

| Kind | Namespace | Normalisation | Uniqueness within a tenant |
|---|---|---|---|
| `external` | the registering source's id | trimmed | one live owner |
| `email` | none | trimmed, lower-cased (treats the local part as case-insensitive) | one **verified** owner; unverified may be shared |
| `phone` | none | international form only; national numbers are ignored | as email |

Nothing is unique across tenants.

States: `observed` to `verified` to `unlinked` (final); `observed` to `unlinked`. Invalid, expired and superseded are not separate states: no rule distinguishes them yet. There is no automatic expiry.
Verification needs a method and either a person with `customer.verify` or, for a provider's own identifier, a live authoritative source.
A reassigned address is handled by unlinking the old link (the row and its period stay) before the new owner can be verified.
Values are stored in clear, protected by row security; no column encryption.
