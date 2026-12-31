# Observability and reporting

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

Logs: `evaluation.case_failed`, `evaluation.run_finished`, codes and counts only. Traceability per result: run → dataset
version and fingerprint → case → config (model, prompt digest, rubric, evaluator, code and runtime versions).
`report <run> [md]` prints totals, critical failures, per-field tables, slices, attack rates, operations and warnings.
No metrics endpoint, dashboard or correlation id to gateway attempts (these requests create no `ai_attempt`).
