# Phase 12 — Observability

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

Logs and counters: `ai.request` (provider, outcome, tokens, cost, latency, estimated), `ai.task_failed`, `ai.task_denied`,
`ai.breaker_opened`; latency buckets; queue depth and age gauges. Alerts in `deploy/alerts.yml`. Per task, `taskTrace` joins task,
attempts and proposal by correlation id. Per workspace spend and failures are on the console's AI page.
Not measured: gateway overhead in production, per-model latency labels, budget utilisation as a metric, time to reconcile. No
distributed tracing. **No service level objective is set**: there is no traffic to base one on.
