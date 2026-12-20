# Operational Concept and System Boundary

| Field | Value |
|---|---|
| Document ID | P1-D09, D10 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | MRS-MIS-001, MRS-DAT-003, MRS-INT-002 |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverables 9 and 10; directive §6 and §8.

## 1. Operational concept

**Normal flow.** A customer writes through a channel. The platform binds it to a tenant, stores it, and resolves the customer to a matched, ambiguous or unknown state. Intelligence labels intent and proposes a resolution with sources. If the answer is read-only, facts are re-read from the system of record and a grounded reply is sent or drafted according to the autonomy level. If an operation is wanted, deterministic policy decides eligibility from trusted facts; where the risk rule demands it, a person approves the exact parameters; the gateway dispatches once; verification reads the outcome; evidence is appended throughout; the customer is told only what is verified.

**Limit flow.** Missing identity, conflicting facts, unresolved policy, unavailable authority or unknown outcome moves the case to a named human queue with what is known and what is missing.

**Autonomy.** L1 observe; L2 recommend; L3 human-approved execution; L4 restricted autonomy; L5 governed multi-step. Promotion is per action type and tenant, on evaluation evidence and approval, and is reversible. New tenants start at L1 or L2.

**Operating roles.** Tenants own their policies, approvals and customer relationship. Miles Platforms owns platform controls, floors and operation.

**The 20 scenarios** are in `14-scenarios.md`.

## 2. System context

```text
Customers ─channels─▶ [ MilesResolve ] ◀─ Agents, supervisors, tenant administrators
Commerce, helpdesk, fulfillment, payment, subscription ◀▶ [ connectors ]
AI providers ◀▶ [ gateway, output untrusted ]    Identity providers ▶ [ authentication ]
Knowledge sources ▶ [ ingestion, content untrusted ]    Cloud, observability ◀▶ [ operations ]
```

## 3. Inside and outside the boundary

| Capability | Inside MilesResolve | Outside |
|---|---|---|
| Interaction ingestion | Receive, verify, store, normalize | Running email or chat networks |
| Customer identity and context | Resolve and assemble with provenance | Owning the customer account of record |
| Customer intelligence | Labelled derived signals | Declaring facts |
| Knowledge intelligence | Govern and retrieve tenant knowledge | Writing the tenant's policies for them |
| AI model access | Governed gateway | Training foundation models |
| Decision intelligence | Proposals | Deciding |
| Deterministic policy | Evaluate tenant rules under platform floors | Judging law or safety cases |
| Authorization | Issue and check authority | Accepting tenant business risk |
| Workflow orchestration | Durable case operations | General business process suite |
| Action execution | Dispatch approved operations | Holding or moving funds itself |
| Outcome verification | Read back and reconcile | Guaranteeing a bank credits money |
| Execution evidence | Record and preserve | Being the source of current state |
| Human-agent operations | Workspace, queues, approvals | Employing the agents |
| Enterprise integration | Connectors | Operating vendor systems |
| Tenant administration | Lifecycle and configuration | The tenant's internal IAM |
| Usage and entitlement | Meter and enforce | Tax and accounting |
| Analytics and reporting | Defined operational metrics | Enterprise data warehouse |
| Security and governance | Platform controls | Tenant's own compliance programme |
| Reliability and operations | Run and recover the platform | Vendor availability |

## 4. Boundary rules

| Data situation | Rule |
|---|---|
| Data entering | Authenticated or verified at the boundary; validated; tenant bound before use; content treated as data |
| Data created by MilesResolve | Cases, decisions, approvals, attempts, verifications, evidence: owned here, attributable |
| Data owned externally | Orders, payments, subscriptions, shipments, provider tickets: never silently authoritative here |
| Data transformed | Keeps source reference, time and transformation version |
| Data cached | Labelled with observation time and freshness limit; never the sole basis of a consequential action when stale |
| Data used by AI models | Minimum needed, tenant-scoped, redacted, under recorded provider terms; output untrusted |
| Data used for decisions | System of record, human confirmation, or a named limited claim; snapshot stored with the decision |
| Data used for execution | Re-read at dispatch where it can change; must match the authorized parameters |
| Data retained as evidence | References and hashes preferred over personal data; retention by class |
| Data exported | Only declared fields to declared destinations, permission-checked and recorded |

**Example.** The commerce platform owns the order record. MilesResolve holds an observation with time, re-reads it before a consequential action, records both values when they disagree, treats the provider as correct for its own facts, and reconciles before acting.
