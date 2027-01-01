# Phase 25: ingestion and processing

- A source is due when its workspace has measurement on and it has not been read for ten minutes.
- First pass reads 400 days; later passes 35 days, by occurrence or update time.
- One transaction per workspace and source: upsert by source record; remove facts the source no longer holds in the
  window; count both sides; record freshness and data checks.
- Repeating a pass gives the same rows. Unchanged rows are not rewritten.
- A failure records `failed` with a code, keeps the old facts and does not stop other sources.
- `workload` is a snapshot: only today's rows are corrected, and it is not reconciled. Days the worker was down are gaps.
- The same worker pass assigns experiment arms and runs due reports.

Gaps: no manual backfill; a raised transform version rewrites only 35 days; a very large first pass is not batched.
