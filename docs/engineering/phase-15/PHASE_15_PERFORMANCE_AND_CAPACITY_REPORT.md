# Phase 15 — Performance and capacity

**Nothing has been measured.** No latency or throughput figure is claimed.

By construction: each decision reads all policies of its type in force (two tables, one query), evaluates in memory and
inserts one row. Work grows with policies × rules. No cache.

Risks to measure first:

- Many policies of one decision type: there is no cap.
- `Intl.DateTimeFormat` is built for each day comparison.
- Publication waits for decisions in progress, and new decisions then wait for publication.
- `decision_record` grows without retention.
- `coverage` scans a version's records; `impact` is limited to 200.
