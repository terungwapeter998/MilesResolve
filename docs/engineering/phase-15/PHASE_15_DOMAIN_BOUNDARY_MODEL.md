# Phase 15 — Domain boundaries

| Concern | Owner | Phase 15 relation |
| --- | --- | --- |
| Business facts and evidence | the module or external system holding them | reads what the host passes in |
| Policy definition, lifecycle, evaluation, decision record | `modules/policy` | owns |
| Authorization to act, risk, human approval | Phase 16 | provides a decision; grants nothing |
| Workflow | Phase 17 | provides stable decision ids; starts nothing |
| Execution and outcome verification | Phase 18 | calls nothing |
| Ledger and reconciliation | Phase 19 | provides record, hashes and correlation ids |

Code: `domain/` is pure (no store, network or clock); `infrastructure/decisions.ts` is the only access to the Phase 15
tables; `api/index.ts` is the only entry point. `apps/shared/decision-facts.ts` joins customer links to the engine, so the
two modules stay unaware of each other.

Owned tables: `app.decision_policy_version`, `app.decision_policy_event`, `app.decision_policy_test_run`,
`app.decision_record`, `ai.platform_policy_version` (registered in `architecture/data-ownership.json`).

Cross-domain database objects: a trigger on `app.inbound_receipt` empties decision facts on erasure, and
`app.require_content` is reused. Every `Result` carries `authorizes: false`.
