# Phase 13 — Observability

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

**Logs and metrics:** `agent.run` (state, code), `agent.tool` (tool, outcome, latency), Phase 12 `ai.request` (tokens, cost,
latency). Counters and sums only; no histograms or percentiles.

**Trace:** the console joins task, model attempts, steps, sources, draft and handoff by task id, with the correlation id shown.
There is no distributed tracing standard or span export; one process does the work.

**Operations view:** Agents page: stuck runs, counts and durations by state, reasons, tool outcomes, waiting handoffs,
definitions, blocked tools. Read-only, from authoritative rows, per workspace. There is no platform-wide dashboard and no
alerting: alert rules for stuck runs and failure rates are still to be written for the deployment's monitoring.
