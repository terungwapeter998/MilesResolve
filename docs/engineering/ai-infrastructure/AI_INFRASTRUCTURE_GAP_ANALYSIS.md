# Gap analysis against the mandate

Written 2026-12-22 by the implementing agent. Not independently reviewed.

## Built
Provider contract and three adapters; model registry with lifecycle; per-task routing with versioned rollback; tenant AI policy; redaction and framing; schema and rule validation; tool gateway; bounded retry, breaker, controlled fallback; evaluation harness and datasets; budgets and usage; counters and alerts; hash-chained ledger; human review queue; tenant screen; operator commands.

## Partly built
| Area | Missing |
|---|---|
| Model lifecycle | `DEGRADED` is set by hand |
| Routing | By task only. No routing by complexity, latency budget or quality score |
| Provider health | Breaker is per process and in memory; no health record |
| Cost | Calculated from our price list; not reconciled to provider bills; no per-workload budget, per-minute rate limit or anomaly detection |
| Observability | Counters only; no spans or latency percentiles in production |
| Tool control | Gateway exists and is tested; no workload gives a model a tool |
| Administration | Registry, evaluations and provider state have no screen |

## Not built
Image and document input; streaming; conversation summarisation and other workloads; tenant or brand instructions; knowledge retrieval; a `model.invoked` event; retention or deletion of AI tasks, attempts and ledger rows; load tests.
