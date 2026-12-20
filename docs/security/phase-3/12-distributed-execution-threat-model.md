# Distributed Execution Threat Model

| Field | Value |
|---|---|
| Document ID | P3-D12 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

| Point | Threat | Rule | Test |
|---|---|---|---|
| Workflow initiation | Actor or tenant not recorded | Persist tenant, actor, intent | Record completeness |
| Authorization snapshot | Stale authority used later | Snapshot for evidence, revalidate at dispatch | Revoke between approve and dispatch |
| Policy version | Rules change mid-flight | Record version; reevaluate if changed | Change policy while queued |
| Retry | Second effect | Idempotency key per intent; unknown is not failed | Timeout injection |
| Delayed job | Tenant suspended meanwhile | Check state at dispatch | Suspend then run |
| Redelivery | Duplicate consumption | Inbox by consumer and event | Deliver twice |
| Recovery after crash | Never-sent confused with sent | Commit dispatching before provider call | Kill between states |
| Cancellation | Cancel after send reported as cancelled | Cancel only before dispatching | Race test |
| Compensation | Compensation skips authorization | It is a new authorized action | Permission test |
| Reconciliation | Wrong tenant's record matched | Match within tenant and connection | Same reference in two tenants |

Retained security context per consequential workflow: tenant, initiating actor, approver, authorization record, policy version, correlation ID.
