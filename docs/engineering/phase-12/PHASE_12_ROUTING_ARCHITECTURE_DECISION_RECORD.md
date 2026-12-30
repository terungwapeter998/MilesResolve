# Phase 12 — Routing

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

**Decision:** a route is a versioned, ordered list of models per task. Eligibility is a pure function returning every reason a model
may not be used; the first eligible model in route order is tried. No cost- or latency-optimising router.
**Why:** deterministic and explainable; there is no traffic to optimise from. Chosen models and exclusions are stored on the task.
**Revisit when:** there is measured quality, latency and cost per model on real data.
