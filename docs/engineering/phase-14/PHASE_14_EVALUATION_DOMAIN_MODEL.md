# Evaluation domain model

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

| Concept | Stored as |
| --- | --- |
| dataset | `app.eval_dataset` |
| dataset version | `app.eval_dataset_version` (draft, approved, deprecated) |
| test case | `app.eval_case` (contract in `domain/case.ts`) |
| annotation, adjudication | `app.eval_annotation`, `app.eval_adjudication` |
| run | `app.eval_run` |
| item result and evidence | `app.eval_item` |
| human review | `app.eval_review` |
| report | `app.eval_report` |
| baseline | `app.eval_baseline` |
| gate decision | `app.eval_gate_decision`, with the scoring profile embedded |
| regression finding | computed; kept inside the gate decision's findings |

Programme and suite have no table: a suite is the set of datasets an operator runs. Evaluators are code, identified by id and
version in every check.
