# Phase 25: access

| Permission | Holders | Allows |
|---|---|---|
| analytics.read | administrator, support manager | measures, record ids, costs, experiments, comparisons, forecasts, savings |
| analytics.export | the same | files, saved and scheduled reports (own) |
| analytics.manage (step-up) | administrator | turn on, costs, assumptions, experiments, all reports |
| support.work | those who work cases | experiment instruction per open case |

The workspace comes from the session, enforced by forced row security. Facts are written only by the system; report
results only once, by the system.

## Platform operator
`platform.analytics_measures`, `_usage`, `_health`: definer functions that first check the operator's live
second-factor session, return totals only and log the read. Measures need five contributing workspaces per cell. Usage and
health are per workspace: volumes, calculated model cost, freshness; no content or outcome. No direct table grant.

Needs security review: the functions run with the superuser who applied the migration; the five-workspace rule does not
stop comparing overlapping windows.

Restricted queues are included in counts and record ids. A small split can describe one case, inside the workspace only.
