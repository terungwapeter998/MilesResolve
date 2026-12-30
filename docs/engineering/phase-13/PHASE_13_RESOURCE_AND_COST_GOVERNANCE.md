# Phase 13 — Resources and cost

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

| Limit | Default | Enforced by |
|---|---|---|
| Runs at once per workspace | 2 (1–10) | database admission |
| Runs per hour per workspace | 30 (0–500) | database admission |
| Steps and time per run | 5, 120 s | code and definition |
| Model calls per run | 2 | code shape |
| Monthly budget, per-request ceiling | workspace AI policy | Phase 12, reserved before sending |

No separate budget per run, per agent or per tool; database tools are not costed. No fairness scheduling beyond one task per
tenant per worker pass.
