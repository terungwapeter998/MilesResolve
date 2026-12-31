# Phase 15 — Fact and evidence contracts

A fact: `name`, `value`, `authority`, `source`, optional `sourceRef`, `observedAt`, optional `expiresAt`.
An input: `type` (string, integer, boolean, money, timestamp, enum), `required`, `accept`, optional `maxAgeSeconds`.

| Authority | Who may state it |
| --- | --- |
| `customer_assertion`, `ai_extracted` | any caller with `decision.evaluate` |
| `human_verified` | a caller who also has `decision.attest` |
| `verified_record`, `external_system`, `derived` | the server only |

The source of a stated fact is replaced by the signed-in person's id.

**Server facts today:** `customer.identity_linked`, when the request names a message and the caller may read customers.

**Not available:** there is no provider for `external_system` or `derived`. A policy that accepts only those cannot be
satisfied through the API. Business values such as order status can currently arrive only as a person's attestation or an
unverified claim.

| Problem | Meaning | Effect |
| --- | --- | --- |
| missing | nothing stated | never false, never permissive |
| unaccepted_authority | stated, not believed | same |
| stale | expired, too old, or observed more than 5 minutes after the decision | same |
| conflicting | accepted fresh sources disagree | human review |

A value of the wrong type refuses the request. `observedAt` is as the caller states it, so `maxAgeSeconds` is only as
good as the source for caller-stated facts.
