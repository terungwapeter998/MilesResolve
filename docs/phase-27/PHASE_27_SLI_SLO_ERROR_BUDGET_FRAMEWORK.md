# Indicators, objectives, budgets

Every target below is a **proposal**. There is no production traffic and nobody has approved one.

| SLI | Definition | Proposed objective (30 days) | Measured now |
|---|---|---|---|
| Edge success | requests without 5xx ÷ all, per surface | 99.5% | yes |
| Edge latency | share under 1 s | 99% | yes |
| Event freshness | oldest pending delivery < 5 min | 99% of time | yes |
| Action certainty | actions not left unknown > 30 min | 99.9% | gauge only |
| Evidence freshness | oldest unsealed < 5 min | 99.5% | yes |

**Budget** for edge success is 0.5% of requests. Burn alerts: 14.4× over 5 m and 1 h (critical), 6× over 1 h and 6 h (high).
**Policy (proposed):** budget spent — only fixes and reliability work ship until it recovers; one critical burn — post-incident
review. History needs 30 days of Prometheus retention, which nothing here configures. `mr:http_error_ratio:rate30d` is the
budget figure; there is no separate SLO dashboard panel for it.
