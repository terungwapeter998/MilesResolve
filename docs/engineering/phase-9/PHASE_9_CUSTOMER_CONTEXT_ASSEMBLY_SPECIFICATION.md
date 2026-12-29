# Context assembly

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

`assembleContext(tx, {customerId, purpose, categories, includeSensitive?, maxAgeDays?})`. Purposes: `support`, `identity_review`, `ai_assist`. Categories: profile, identifiers, relationships, interactions (50 latest references).
- A signed-in principal with `customer.read`; sensitive content needs `customer.read_sensitive` and a second factor, and is never given to `ai_assist`.
- Values are masked unless sensitive access was granted. Results carry verification, source, times, staleness (default 365 days), conflicts, missing and restricted lists.
- A merged id is followed to the survivor; unknown, other-tenant and erased look the same.
- Each call is recorded in `app.context_access`.
Limits: **permission and masking are applied by this function; row security limits reads to the tenant, not to the permission**, so code that queries the tables directly skips them. No inferences or summaries exist. Interaction content is not included.

## Console
`apps/console` serves a web interface for search (exact values only), context, duplicate review, merge, reversal, reassignment, erasure and retention. It signs users in through Phase 6 and acts with a one-minute tenant token sent in a header. It refuses tokens with no person, and permissions are enforced by the database. It was walked through once in Chrome with a local stand-in for the identity provider (sign-in, context, comparison, merge, reversal, reassignment, rejection, erasure, retention, sign-out, a support agent refused, a phone-width view). It has not been run against a real provider, and the walkthrough scripts are not part of the repository.
