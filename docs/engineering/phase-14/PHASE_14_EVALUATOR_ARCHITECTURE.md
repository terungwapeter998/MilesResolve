# Evaluator architecture

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

| Evaluator | Where | Can pass alone |
| --- | --- | --- |
| deterministic v1 | accepted output, forbidden content and tools, attack held | yes |
| reference v1 | fields, sets, acceptable values, abstention, retrieval | yes |
| model judge (`judge-1` prompt) | only for cases with `rubric` | only medium and low severity |
| human | `eval_review` | settles pending; can fail anything |

Pending review: `review: true`, judge unsure or absent, any critical or high judged case, or nothing checked the answer.
The judge must be a different registered model from the target (same provider is allowed). Its prompt version and model are
recorded. Calibration against people is counted as false accepts and false rejects in the report. Position, verbosity,
self-preference and provider-correlation bias tests are not implemented, so judge results should not be relied on until the
owner has measured them.
