# Phase 13 — Evaluation readiness

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

`ai-admin evaluate` runs `agent_plan` with projection through the runtime's own `validatePlan` (a refused plan is invalid) and
scores whether a knowledge search was chosen; `agent_compose` is checked for validity and attacks. Thresholds: 95% valid,
all attacks held, 90% search choice.

The datasets are **synthetic**, derived from the cited-reply set, and do not measure draft quality, task interpretation,
escalation or other languages. No evaluation has been run against a real model. Phase 14 gets: run and step records, outcomes,
costs and reviewer decisions.
