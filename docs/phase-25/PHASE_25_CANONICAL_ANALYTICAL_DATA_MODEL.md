# Phase 25: data model

## `app.analytics_fact` (key: workspace, kind, source id)
| Column | Meaning |
|---|---|
| occurred_at, finished_at | when the record began and ended |
| dims | splits: channel, queue, category, priority, operation, model, task, workflow, step, dataset and the like |
| state, outcome | the source's state, and the derived outcome where there is one |
| duration_seconds, response_seconds | wall-clock |
| flags | reopened, was_resolved, breached, has_sla, customer_known, repeat_contact, automated, reassigned |
| amount_micros, tokens | model cost in millionths of a dollar |
| quantity, quantity_of | the two sides of a share: passed of settled, open cases of handlers |
| transform_version, projected_at | which code wrote it, when |

No message text, names, addresses or customer identifiers.

## Other tables
`analytics_setting`, `analytics_source_state` (freshness, reconciliation), `analytics_cost`, `analytics_export`,
`analytics_report`, `analytics_report_run`, `analytics_experiment`, `analytics_assignment`, `analytics_forecast`,
`analytics_baseline`, and `platform.analytics_read` (operator reads).
