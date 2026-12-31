# Previous phases

"Code" means it exists on reading. None was run for this assessment.

| Dependency | Implementation | Test evidence now | Concern | Decision |
| --- | --- | --- | --- | --- |
| 5 Tenant | Signed tenant token; forced RLS; suspended tenants refused | Suites exist, not run | New tables unverified | Use as is |
| 6 Identity | Roles, permissions, MFA | Suites exist, not run | None new | Re-check requester at send |
| 7 Data | Constraints and triggers | Not run | | Extend |
| 8 Events | Outbox `app.event`, relay | Not run | No consumer of the new event | Publish to it |
| 9, 10, 11 Customer, language, knowledge | Code | Not run | Not used by execution | None |
| 12, 13 AI gateway, agents | Agent may only store a suggestion | Not run | No agent produces suggestions | Keep: a person must ask |
| 14 Evaluation | Code | Not run | Does not cover execution | None |
| 15 Policy | `app.operation_refusals` for actions; separate decision engine | Not run | The decision engine is not consulted per action | Keep refusal rules |
| 16 Authorization | Optional gate with single-use grants | **Never run** | Off unless a workspace enforces it | Keep; add an always-on permission check |
| 17 Workflow | Database state machine | **Never run** | | Treat `accepted` as in flight |
