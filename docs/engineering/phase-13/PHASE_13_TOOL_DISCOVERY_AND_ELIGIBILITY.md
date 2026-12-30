# Phase 13 — Tool discovery and eligibility

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

Offered to a plan: plannable, matches the purpose, in the run's definition version, and not blocked, retired or switched off by
the workspace. The prompt describes the two read tools; the response schema lists their names.

Permission is **not** part of discovery: it is asked when the tool runs, so a withdrawal between planning and execution counts.
A requester without a permission still has the tool offered and is stopped at it.

The prompt text is fixed per version and does not change when a tool is switched off; a plan that uses a switched-off tool is
refused. Filters in the brief for jurisdiction, risk tier and data classification are not implemented; classification is
applied to the model choice instead.
