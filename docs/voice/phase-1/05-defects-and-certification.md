# MR-VCE Phase 1: defects, debt and certification

## Certification: not certified
The independent audit returned **FAIL**. The defects below were then changed in code. Testing was stopped by the owner on
2027-01-02 until Phase 13, so **no fix has been run, compiled or re-audited**, and the FAIL stands until it is.

## What was run, before the fixes
Voice database suite 22 cases, 0 failed; unit tests 458, 0 failed; type check clean; architecture 0 violations; SQL
ownership 0 violations. The full database regression was stopped after five suites (action, agent, AI performance, AI,
configuration), all passing. The migration policy gate fails for want of security review references.

## Defects changed, unverified
| Id | Severity | Defect | Root cause | Change |
|---|---|---|---|---|
| V-01 | P1 | Events for a call whose dial answer was lost were discarded | matched only by provider reference | the provider echoes the dial key; matched to an outbound call with no reference |
| V-02 | P1 | `ended` before `ringing` was lost, leaving a finished call ringing | no path from `initializing` | transition added |
| V-03 | P1 | One workspace could block or probe another's call references | reference unique across the platform; staff could set one | unique per workspace; set only while dialling |
| V-04 | P1 | Numbers survived erasure (inbound calls; hash of the number) | matched by customer only; number in the fingerprint | matched by number too, before identifiers are cleared; number out of the fingerprint |
| V-05 | P1 | Capacity not enforced when outcomes were unknown | unknown held no place | holds one for 4 hours; turns count as progress |
| V-06 | P2 | A member with no role could suppress events | no permission check | requires `voice.operate` for a person |
| V-07 | P2 | Staff could mark calls connected or completed, metering them | any table transition allowed to staff | staff may only start, stop and reconcile |
| V-08 | P2 | A null version skipped the concurrency check | `<>` | `IS DISTINCT FROM` |
| V-09 | P2 | Withdrawal or suspension after opening did not stop the dial | admitted at opening only | admitted again at the claim |
| V-10 | P2 | An offset as time zone shifted calling hours | JavaScript and PostgreSQL read its sign differently | zone names only |
| V-11 | P2 | Numbers of never-reconciled calls kept for ever | retention needed an end time | applies to unknown calls |
| V-12 | P2 | Facets of different models added up to a qualified language | grouped by language only | all four from one provider model |
| V-13 | P2 | Events written for a workspace that is not active | no state check | refused, so the provider redelivers |
| V-14 | P2 | A cross-workspace event could move another's call | not bound to the signing connection | bound (this one was run: 22/22) |

## Open
| Item | Owner | Needed in |
|---|---|---|
| Consent records and campaign purpose are not read; no call is attached to a campaign | engineering | Phase 7 |
| The refund block applies only to operations a call is linked to | engineering | Phase 6 |
| A call placed and then abandoned is logged, not hung up | engineering | Phase 3 |
| No use case opens an inbound call, hangs up, or attaches a conversation | engineering | Phase 3 |
| Speech from separate providers cannot be qualified as a combination | engineering | Phase 4 |
| Language selection ignores locale; default and fallback settings are unused | engineering | Phase 5 |
| Anyone with `voice.read` can select numbers directly | engineering | Phase 2 |
| Constraint validation holds locks for the migration's transaction | engineering | before a large deployment |
| The refund test never reaches the refusal it names; restriction, calling hours, retention, recovery hold and sandbox are untested | engineering | Phase 13 |
| Migration policy annotations need a real security review | owner | before release |
| No webhook route, carrier, speech provider or caller verification | owner decisions D2, D6 | Phases 3 and 6 |
