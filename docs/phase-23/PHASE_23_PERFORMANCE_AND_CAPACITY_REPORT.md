# Phase 23: performance and capacity

**No benchmark, load test or capacity measurement was run.** There are no figures for latency, throughput, memory
or large-history behaviour, and no targets are claimed.

Bounds that limit cost: 64 KiB documents, 40 nodes, 20 steps, 50 tests, 500 definitions and versions, 100
deployments returned per view. The compiler's ordering is quadratic in node count, bounded at 40.
To measure: validate and publish latency, concurrent publication of one configuration, list queries at the quotas.
