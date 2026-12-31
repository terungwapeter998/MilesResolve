# Events

Written in migration 003; not compiled, applied or run.

**Published:** `workflow.run_finished` v1 (`runId`, `state`, `code`), when a run succeeds, fails or is cancelled. The database writes it in the same transaction as the ending, whoever ended the run. No consumer subscribes to it yet.

**Awaited:** an `event` step waits for an event of a catalogued type whose aggregate is the run's subject (`subjectId`, given at start), recorded no earlier than the run's creation. One event finishes one step. The runner finds it by reading `app.event`; there is no subscription and the relay is unchanged. An event that retention has removed can no longer be matched.

A signal is still sent through the console API by a signed-in principal with `workflow.operate`, to one named run. A signal sent before the run reaches the step still counts when it gets there.
