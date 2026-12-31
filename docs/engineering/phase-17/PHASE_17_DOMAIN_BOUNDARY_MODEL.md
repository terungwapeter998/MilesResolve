# Domain boundaries

`modules/workflow` owns definitions, runs, history, signals, tasks and faults. It imports no other module. The worker (`apps/worker/operations.ts`) connects it to approval and execution.

The store reads `app.decision_record`; execution calls `app.workflow_action_held`. The workflow decides no business question, grants no permission and sends nothing.
