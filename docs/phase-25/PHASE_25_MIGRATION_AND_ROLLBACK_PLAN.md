# Phase 25: migration and rollback

Apply in manifest order, as a superuser: `001_analytics.sql`, then `002_reports_studies.sql`. Both are additive, each one
transaction. 002 adds two nullable columns to the fact table, new tables and three platform functions. Neither has been
applied anywhere. Apply to a copy first. Production changes are not authorized.

Deploy order: migrations, then console and worker. New code before the migrations fails on analytics routes and jobs.

Rollback: turn measurement off per workspace, set reports inactive, stop experiments, deploy the previous code. The
added tables and columns are ignored by old code. Dropping them loses entered costs, assumptions and experiment records;
facts can be rebuilt except workload snapshots.
