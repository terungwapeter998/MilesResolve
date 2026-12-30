# Phase 13 — Planning and plan validation

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

The model returns `{"steps":[{"tool","query"}]}`, shape-checked by Phase 12, then converted and checked again by `validatePlan`:
size under 4,000 bytes; exactly one `steps` list; no extra keys; at most the definition's steps; every tool registered, offered
for this purpose, enabled and in the definition; arguments exactly matching the tool's shape; no repeated call.

One failing step refuses the whole plan and nothing runs; the run is handed to a person with the reason.

Steps run one after another and do not depend on each other, so there is no dependency graph to validate. The plan is made from
the message alone, before any tool result exists. There is no replanning. The brief's plan fields for assumptions, expected
outputs, risk and estimates are not asked of the model: nothing would rely on its answer.
