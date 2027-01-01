# Phase 25: data quality

Each source records status (ok, failed, discrepancy), time, source and fact counts, and checks such as finished before
started. Results show fresh, stale (over 60 minutes), failed, discrepancy, or never read. Never read gives no points.
Files carry the status in every row.

Not done: quarantine of bad records, schema drift detection, completeness against external systems, restatement history,
and a flag that the latest period is incomplete. Reconciliation compares counts only, not values.
