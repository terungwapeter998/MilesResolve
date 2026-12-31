# Operations

Metrics: `mr_workflow_runs_open{state}`, `_suspended`, `_quarantined`, `mr_workflow_tasks_overdue`. Three alerts in `deploy/alerts.yml`. No latency or throughput measures, no tracing.

Console, Workflows: versions, tasks, runs with suspend, resume, terminate, try again, send signal and undo.

Set aside: read the fault code, fix the cause, Try again; otherwise Terminate. Platform stop: set `ai.workflow_switch` to DISABLED.
