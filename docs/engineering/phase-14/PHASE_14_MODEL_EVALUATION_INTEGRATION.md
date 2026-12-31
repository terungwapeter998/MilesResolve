# Model evaluation integration

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.


`apps/eval-admin` uses `createProvider`, `redact`, `frame`, `validate`, `TASKS` from the ai-runtime API, reads `ai.model` and
`ai.prompt`, refuses disabled, revoked, retired or unpriced models, and records `ai.evaluation_spend` with purpose
`evaluation`. Judge spend is recorded under task `judge`.

A gate decision can become the passed evaluation that publication asks for:

1. `eval-admin trust-workspace yes "<reason>"`: an operator vouches for the workspace, which writes its own gate profiles.
2. `eval-admin publish-evidence <gate-decision-id>`: inserts an `ai.evaluation` row. The database (evaluation 003) takes model,
   task, prompt version and figures from the decision's run; the statement cannot supply them.

It is refused unless the decision is a PASS or PASS_WITH_RESTRICTIONS that included adversarial cases, the run is complete and
not on development data, the prompt text is unchanged, and nothing newer contradicts it. Publishing the model or route stays a
separate `ai-admin` step, with its second person. `ai-admin evaluate` still works as before.

Only tasks with a stored prompt (triage, reply_draft, interpret, cited_reply) can be linked. Tenant AI policy and budgets do
not apply to these operator requests; do not register datasets derived from a workspace whose policy forbids the provider.
Runs with a model are `provider_dependent`: model aliases can move.
