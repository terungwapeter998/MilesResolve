# Phase 25: repository assessment

Baseline: branch `phase-11-knowledge`, HEAD 8235f44; Phases 19 to 24 uncommitted. This assessment covers what Phase 25
reads. It did not re-verify Phases 0 to 24, and **no test was run**, so every upstream capability below is
IMPLEMENTED_NOT_VERIFIED here.

## Analytical capability before this phase
| Found | Where |
|---|---|
| Case figures for the last N days, per caller's visibility | `modules/support/infrastructure/store.ts` `metrics`, `quality` |
| Model evaluation metrics and reports | `modules/evaluation/domain` |
| Operational gauges and alerts | `apps/worker/main.ts`, `deploy/alerts.yml` |

No metric registry, historical facts, cost records, export of measures or freshness indication was found by graph query.
The existing case figures were left as they are; two of them (means and medians of response time) overlap the new
metrics and should be retired or pointed at the registry.

## Sources used
Cases and resolutions (Phase 20), actions (18), model calls and proposals (12), agent runs (13), workflow runs (17),
send-policy decisions (15), connector synchronisations (22), inbound messages (3/8), continuity decisions (24).

## Not used, and why
Events (8): the facts are rebuilt from current records, which handles late and corrected data without replay.
Evidence ledger (19): not read; a fact carries its source record's id. Authorization decisions (16), workspace activity
(21), configuration versions (23): no metric yet. Evaluation runs (14) and approvals (16, 18) are now sources.

## Risks
Source columns may change and break a projection (it then fails visibly, per source). Provider bills, messaging and
infrastructure costs are not recorded anywhere, so only hand-entered values exist for them.
