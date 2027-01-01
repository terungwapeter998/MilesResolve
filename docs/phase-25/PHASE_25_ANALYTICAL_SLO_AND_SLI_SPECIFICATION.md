# Phase 25: service levels

Proposed, not measured, not agreed.

| Indicator | Proposed objective | Seen through |
|---|---|---|
| Age of each source | under 60 minutes, 99% of the time | source state, `mr_analytics_sources`, alert MeasuresNotRebuilding |
| Failed or discrepant sources | none for more than 30 minutes | the same; `analytics-health` |
| Query time | 95% under 2 s | HTTP timings |
| Report runs | within 15 minutes of due | no indicator yet |
| Figure correctness | every count reconciles | counts only |

No dashboards or alerts for query time or report lateness.
