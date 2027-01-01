# Phase 26: threat model

| Threat | Answer | Residual |
|---|---|---|
| Cross-workspace access | forced row security, tenant in every key | untested |
| One person prepares and approves | triggers compare people | a person with two accounts |
| History rewritten | triggers refuse edits and deletes | database superuser |
| Data destroyed during a dispute | holds in triggers | derived stores not covered |
| Erased data returns | journal replay | manual, partial, unsigned |
| Data sent to an unapproved party | attempt and connector checks | endpoints, gateways, evaluations |
| False claim of erasure or compliance | verified versus attested; no compliance status | false attestations |
| Impersonated requester | verification note, second approver | judgement of the people |
| Export carries others' data | separate permission, marked unreviewed | nothing forces review |
| Governance records become a data store | few free-text fields, permission to read | notes may hold personal data |
| Enforcement breaks work | off by default; refusals are recorded | a wrong entry stops AI calls |

Scenarios: `PHASE_26_ADVERSARIAL_SCENARIO_CATALOGUE.md`. No security review has been done.
