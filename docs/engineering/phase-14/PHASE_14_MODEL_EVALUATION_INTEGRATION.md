# Model evaluation integration

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

`apps/eval-admin` uses `createProvider`, `redact`, `frame`, `validate`, `TASKS` from the ai-runtime API, reads `ai.model` and
`ai.prompt`, refuses disabled, revoked, retired or unpriced models, and records `ai.evaluation_spend` with purpose
`evaluation`. Judge spend is recorded under task `judge`.

It does not write `ai.evaluation`, so a Phase 14 run does not satisfy the route publication gate; `ai-admin evaluate` still
does that. Connecting the two is an owner decision. Tenant AI policy and budgets do not apply to these operator requests, as
for `ai-admin evaluate`; do not register datasets derived from a workspace whose policy forbids the provider.
Runs with a model are `provider_dependent`: model aliases can move.
