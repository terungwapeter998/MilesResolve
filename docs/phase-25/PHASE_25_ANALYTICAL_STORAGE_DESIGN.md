# Phase 25: storage

PostgreSQL 16, schema `app`, forced row security on every analytics table.

| Table | Kept | Removed by |
|---|---|---|
| analytics_fact | 400 days | worker |
| analytics_report_run | 90 days, each at most 2 MB | worker |
| cost, export, forecast, baseline, experiment, assignment | indefinitely | nothing; void or replace only |

No partitioning, materialised views or pre-aggregation. Query cost grows with the facts in the window. Add indexes or
partitions only after measuring; no capacity figure exists. Backup and restore are the database's; facts can also be
rebuilt for as far as the sources still hold records, except workload snapshots.
