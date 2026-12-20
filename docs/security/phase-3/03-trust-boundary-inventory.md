# Trust Boundary Inventory

| Field | Value |
|---|---|
| Document ID | P3-D03 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

Extends TB-01 to TB-10 of Phase 2 (12-security).

| ID | Boundary | Data or authority crossing | Authenticates the caller | Authorizes | If it fails | Built |
|---|---|---|---|---|---|---|
| TB-01 | Browser to API | Credentials, customer data | Session | Access module per route | Deny | No |
| TB-02 | Provider to webhook intake | Events | Signature | Connection binding | Reject | No |
| TB-03 | API and worker to database | All tenant data | Database role | Grants and RLS | No rows | No (reference only) |
| TB-04 | Platform to model provider | Redacted content | Provider credential | Egress allow-list | No call | No |
| TB-05 | Model output into platform | Untrusted proposals | None possible | Schema and registered types | Discard | No |
| TB-06 | Documents into retrieval | Untrusted content | Source registration | Access filter | Exclude | No |
| TB-07 | Worker to business systems | Money and order changes | Tenant credential | Authorization record, stop check | Do not send | No |
| TB-08 | Platform staff to tenant data | Customer content | MFA | Second-person grant, 8 h | Deny | No |
| TB-09 | Module to module | Calls | None at run time | Dependency rules | Not a boundary | No |
| TB-10 | Pipeline to production | Code and secrets | Short-lived identity | Protected branch and review | No deploy | Workflow written |
| TB-11 | Developer machine to repository | Source, approvals | GitHub account | Branch protection (unverified) | Unknown | Partly |
| TB-12 | Dispatcher to all tenants' outbox | Envelopes | Dedicated role | Column grants | No read | No (reference only) |
| TB-13 | Backup and restore | Whole database | Infrastructure identity | Restricted role, two persons for restore | No restore | No |
| TB-14 | Telemetry export | Operational metadata | Service identity | Allow-listed fields | Drop | No |

TB-12 to TB-14 are new. The infrastructure control plane can override TB-03, TB-07 and TB-13; today one person holds it (P2-RISK-03).
