# Upstream dependency verification

Status is from reading the code, not from running it.

| Phase | Used by Phase 16 | Status |
| --- | --- | --- |
| 5 tenancy | `app.current_tenant`, forced row-level security | Present |
| 6 identity | `app.decide`, `app.require`, `app.current_mfa`, delegation | Present. The token says whether a second factor was used, not when |
| 9 customer | `app.customer_entity` as a resource | Present |
| 13 agents | Service principals and delegation | Present. No agent tool calls Phase 16 |
| 14 evaluation | None | No authorization evaluation cases were added |
| 15 decisions | `app.decision_record`, policy version states | Present, never run |
| 16/18 earlier work | `app.operation`, `app.operation_approval` | Present |

Phases 5 to 15 have not been verified by a test run as part of this phase.
