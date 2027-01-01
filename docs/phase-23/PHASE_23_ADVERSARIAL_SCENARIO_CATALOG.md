# Phase 23: adversarial scenario catalogue

**60 distinct scenarios were executed; 200 were required. AG-23-043 is not met.** Variations were not counted to
close the gap. "Pass" is the result when last run.

## Unit (`apps/test/configuration.test.ts`), all pass
| Id | Scenario |
|---|---|
| C-01 to C-03 | two-node loop; self loop; unreachable node |
| C-04 to C-08 | missing connection; duplicate edge; wrong port; edge to nothing; empty workflow |
| C-09 to C-14 | script node; prototype-name node; extra field; SQL in a number; secret reference in a name; extra root key |
| C-15 to C-20 | unknown operation; disabled operation; decision without policy; unknown event; zero approvers; one-item parallel |
| C-21 to C-25 | too many steps; chain over limit; too many nodes; unjoinable paths; too many tests |
| C-26 to C-30 | test naming no step; impossible answer; failing test; action untested; action without approval |
| C-31 to C-36 | threshold over ceiling; negative; chosen policy layer; prototype template; injected rules; absurd window |
| C-37 to C-40 | response after resolution; duplicate priority; priority out of range; smuggled tenant id |

## Database (`security/tests/rls/configuration_check.mjs`), all pass
| Id | Scenario |
|---|---|
| C-41 | simulation starts a run |
| C-42, C-43 | edit submitted content; forge digest, risk or author |
| C-44 to C-47 | author publishes or no second factor; skip environments; missing, made-up or bypassed grant; grant before approval |
| C-48, C-49 | define a managed workflow directly; publish without the target's permission |
| C-50 to C-52 | lost update; editor approves; stale publication |
| C-53, C-54 | reused grant; rollback as a promotion shortcut |
| C-55, C-56 | weak approval for critical change; operation switched off after approval |
| C-57, C-58 | other tenant; member without permission |
| C-59, C-60 | publication silently publishes a policy; hostile import with forged report |

## Not executed, unresolved
| Id | Scenario | Status |
|---|---|---|
| U-01 | two publishers in parallel on real connections | lock written, race not driven |
| U-02 | grant expiry and revocation for a configuration | relies on Phase 16 |
| U-03 | 501st definition or version | limit written, not reached |
| U-04 | process crash in the middle of publication | relies on the transaction |
| U-05 | duplicate or delayed configuration events | no consumer exists |
| U-06 | script text in titles rendered in a browser | screen never rendered |
| U-07 | oversized or slow request bodies on these routes | not driven |
| U-08 | publication while a run of the old version is mid-step | relies on Phase 17 |
| U-09 | backup and restore with deployments present | not drilled |
| U-10 | forged compiled steps from a compromised console | open design limit |
