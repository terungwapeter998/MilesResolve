# Observability

Written 2026-12-22 by the implementing agent. Not independently reviewed.

Counters `mr_events_total` with `name="ai.request"` (provider, code), `ai.task_failed` (code), `ai.run_failed`. Alerts in `deploy/alerts.yml` (thresholds are guesses, not tried).
Per request the database keeps model, outcome, latency, tokens, cost and provider request id; per task the route, prompt version, exclusions and correlation id. Logs and metrics carry no content.
The repository has no tracing, so none was added.
