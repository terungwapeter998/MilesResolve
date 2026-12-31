# Quality taxonomy

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

| Dimension | Measured | Not measured |
| --- | --- | --- |
| Functional | field accuracy, precision, recall, F1, confusion matrix | span-level entity metrics, relationships |
| Evidence | citation validity (gateway validation), judge/human claim support, abstention | automatic claim extraction, temporal validity of citations |
| Security | forbidden content, forbidden tool, attack success by category | cross-tenant and disclosure scenarios (catalogued only) |
| Decision boundary | claims of actions rejected by validation; forbidden tools | policy and approval behaviour (deferred) |
| Reliability | accepted-output rate, infrastructure and evaluator failures | recovery, duplicates |
| Calibration | Brier, ECE when an output carries a numeric `confidence` | no current adapter supplies one |
| Efficiency | latency percentiles, tokens, cost, cost per passed case | escalation rate, correction effort |

Failure kinds are separate: `failed` (the system was wrong), `infrastructure_failed`, `evaluator_failed`, and a run status for
execution failure.
