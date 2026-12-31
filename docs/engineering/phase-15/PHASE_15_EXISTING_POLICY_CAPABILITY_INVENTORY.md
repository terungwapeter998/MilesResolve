# Phase 15 — Policy capability that already existed

| Capability | Where | Character | Kept? |
| --- | --- | --- | --- |
| Send policy per workspace | `app.send_policy`, `app.send_refusals` | Fixed checks in SQL | Yes, unchanged |
| Delivery endpoints | `app.delivery_endpoint` | Configuration | Yes |
| Send decisions log | `app.policy_decision` | Append-only record | Yes |
| Operation types and rules | `ai.operation_type`, `app.operation_rule`, `app.operation_refusals` | Fixed checks in SQL | Yes |
| Operation decisions | `app.operation_decision` | Append-only record | Yes |
| AI use policy per tenant | `app.ai_policy` | Which providers may see what | Yes; a different subject |
| Identity matching rules | `modules/customer/domain/rules.ts` | Deterministic code | Yes |
| Evaluation quality gates | `modules/evaluation` | Release gates | Yes; a different subject |

None of these offers versioned, approvable, explainable business policy. The new tables are separate and no name is reused
with another meaning; `app.policy_decision` (send decisions) and `app.decision_record` (Phase 15) are different things.
