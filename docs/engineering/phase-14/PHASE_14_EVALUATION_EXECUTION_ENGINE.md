# Evaluation execution engine

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

Code: `application/run.ts`. Steps: claim the run (5 minute lease) → load cases → for each, insert a `started` item, call the
target, check, ask the judge if the case has a rubric and no check failed, record → set run status → publish a report.

Controls from the run configuration: `budgetMicros` (default 0: nothing billed may be sent), `concurrency` (default 2, max 8),
`caseTimeoutMs` (120 s), `maxMillis` (1 h). The worst-case cost of a case is reserved before it starts. Five consecutive target
failures stop the run. Cancellation is checked between cases; a request in flight finishes.

Honesty and recovery: a run is `completed` only when every case has a result (database rule). `resume` turns abandoned
`started` items into `submission_unknown` and does not resend them; infrastructure failures are final for that run, so a new run
is needed to evaluate them. Item primary key prevents executing a case twice.

Isolation: adapters can only call a model, compute identity rules or search knowledge. Retrieval writes a retrieval log row in
the evaluation workspace. Model requests are real and billed; there is no provider sandbox.

Limits: a killed process loses the unrecorded spend meter; platform monthly spend limits are not consulted; no queue or
fairness between workspaces.
