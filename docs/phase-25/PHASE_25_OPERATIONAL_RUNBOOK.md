# Phase 25: runbook

| Symptom | Check | Action |
|---|---|---|
| MeasuresNotRebuilding | `analytics-health`; worker log `analytics.*_failed` with code | fix cause; the next pass retries |
| A figure looks wrong | data status; records behind it; source rows | if the projection is wrong, fix, raise transform version |
| Discrepancy persists | source and fact counts | report; rows changing mid-pass clear themselves |
| Report missing | run list status; `owner_not_permitted`; worker log `analytics.task_failed` | restore permission or save anew |
| No experiment arms | experiment running; worker alive; eligibility | |
| Measurement must stop | | turn off in the workspace; old facts age out |

There is no backfill command: facts older than 35 days that were deleted do not come back by themselves.
