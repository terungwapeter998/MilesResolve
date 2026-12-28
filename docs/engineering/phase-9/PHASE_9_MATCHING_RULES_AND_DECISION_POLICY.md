# Matching rules (ruleset 1)

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

Code: `modules/customer/domain/rules.ts`. No similarity, no weights, no scores, no AI; so there is no matching model to calibrate and no precision or recall to report.

| Order | Condition | Outcome | Effect |
|---|---|---|---|
| 1 | no usable identifier | `INSUFFICIENT_EVIDENCE` | none |
| 2 | verified identifiers belong to different customers | `CONFLICT` | candidate |
| 3 | the owner has another identity at the same provider | `CONFLICT` | candidate |
| 4 | a verified provider identifier matches | `EXACT_VERIFIED_MATCH` | associate |
| 5 | authoritative source verifies an address that one customer holds verified | `DETERMINISTIC_MATCH` | associate |
| 6 | matches a verified value otherwise | `PROBABLE_MATCH` | person decides |
| 7 | authoritative source, unknown identifier of its own | `NEW_CUSTOMER` | create; shared values raise candidates |
| 8 | matches an unverified value | `POSSIBLE_MATCH` | person decides |
| 9 | nothing matches | `NO_MATCH` | none |

Name and postal address are never used to match. A manual review outcome is a merge or a rejected candidate, not a new resolution outcome.
