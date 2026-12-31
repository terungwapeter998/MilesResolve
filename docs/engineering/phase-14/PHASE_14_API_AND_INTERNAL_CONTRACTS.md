# API and internal contracts

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

Only surface: `modules/evaluation/api/index.ts` and `apps/eval-admin/cli.ts`. No HTTP API.
Submission: dataset, version, config (`model`, `promptVersion`, `judgeModel?`, `purpose?`, `budgetMicros`, `concurrency?`,
`caseTimeoutMs?`, `maxMillis?`). Tenant and principal come from the session. Host ports: `Target`, `Judge` (`application/run.ts`).
Commands: register, datasets, cases, annotate, adjudicate, agreement, approve, deprecate, run, resume, cancel, review, report,
baseline, compare, gate, convert, scenarios, trust-workspace, publish-evidence.

Console: `/api/evaluation/...` (`apps/console/evaluation-routes.ts`) serves the Evaluation and Quality screens: datasets,
labelling, adjudication, agreement, approval, runs, results, reviews, regression, baselines, gate decisions, monitoring
settings, baselines and samples. Registering datasets and starting runs stay on the command line. Reviewers need no operator
account: grant the `evaluation_reviewer` role.
Environment: PG*, MR_TOKEN_KEY_FILE, MR_TOKEN_KID, MR_TENANT_ID, MR_OPERATOR_ID, MR_OPERATOR_SESSION_ID,
MR_OPERATOR_SESSION_SECRET_FILE, MR_AI_<PROVIDER>_KEY_FILE, MR_CODE_VERSION (optional).

Errors are messages and database codes (42501 refused, 55000 state rule, 23514 invalid); run outcome codes are
`budget_exceeded`, `time_limit`, `cancelled`, `target_unavailable`, `persistence_failure`, `cases_not_evaluated`. The brief's
named error taxonomy is not implemented as a type.
