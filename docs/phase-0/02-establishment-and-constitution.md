# Project Establishment and System Constitution

> **Phase 1 note (2026-12-20, proposed, pending approval):** Sections 2 to 6 are revised by `docs/phase-1/` (documents 03 to 07).

Deliverables 1–8. Status: **PROPOSED** until the owner approves it.

## 1. Project charter

- **Project:** MilesResolve. **Organization:** Miles Platforms Group. **Authority:** Project Owner (E-06 names Terungwa Peter, CEO/Founder).
- **Product:** enterprise Customer Resolution, Service Operations and Execution Platform.
- **Delivery:** Phase 0, then eight programs holding 30 constituent phases.
- **Initial wedge (APPROVED in E-04 §6):** Shopify/DTC customer support.
- **Phase 0 authorizes:** investigation and documentation. It authorizes no product code, migration, infrastructure or external action.
- **Commercial targets (E-04 §21.3, targets not guarantees):** five pilot brands; at least 50% less manual triage time; 25–40% automation of eligible routine tickets; zero unauthorized consequential actions.
- **Capacity, budget, timeline:** UNKNOWN (OD-06). No dates are estimated.

## 2. Mission

Understand customer issues, decide within approved authority, execute, verify the outcome, and keep evidence of it. Answering questions is not the mission.

| ID | Mission objective | Success measure | Failure condition |
|----|-------------------|-----------------|-------------------|
| MO-1 | Resolve customer issues verifiably | Verified resolution rate, reopen rate | A case reported resolved without its required evidence |
| MO-2 | Never act beyond authority | Unauthorized action count = 0 | Any consequential action without a valid authorization record |
| MO-3 | Keep tenants isolated | Cross-tenant access count = 0 | Any cross-tenant read, write or inference |
| MO-4 | Reduce human effort | Human effort per resolution against pilot baseline | No reduction, or reduction by skipping verification |
| MO-5 | Give evidence for every decision | Consequential actions with complete evidence = 100% | A gap in the chain from request to verified outcome |

Targets for MO-1 and MO-4 are set from pilot baselines.

## 3. System constitution

### 3.1 Authority hierarchy

1. Law and human safety.
2. Miles Platforms Group Global Engineering Constitution (E-06). Project rules may be stricter, never silently weaker.
3. This System Constitution and its engineering laws.
4. Approved ADRs.
5. Program and phase specifications.
6. Code and configuration.

When integrity properties conflict, E-06 §45 orders them: safety, legal, security, data integrity, invariants, correctness, availability, performance, convenience, speed.

### 3.2 Operating principle (mandatory)

AI proposes. Deterministic decision authority evaluates. Authorization permits. Execution performs. Verification establishes the outcome. Evidence records what happened. Governance controls the system.

### 3.3 Classes of statement

| Class | Contents |
|-------|----------|
| Mandatory principles | §3.2, the laws in §4, the prohibitions in §3.5 |
| Requirements to implement | `07-requirements.md` |
| Open architectural decisions | ADRs marked PROPOSED or OPEN in `05-decisions.md` |
| Proposed capabilities awaiting approval | Allocation of the 15 E-05 areas; the first slice |
| Outside current scope | §7 exclusions |

### 3.4 Principles

- **Security:** server-side enforcement, deny by default, least privilege, defense in depth, fail closed.
- **Data ownership:** every critical fact has one authoritative owner. External systems own their state (Shopify owns order state); MilesResolve holds observations with source and time.
- **AI governance:** model output is untrusted input; models, prompts and tools are versioned and evaluated before promotion.
- **Privacy and retention:** collect the minimum, classify it, define retention before collecting.
- **Reliability and recovery:** every consequential operation has persisted state and a recovery path.
- **Change governance:** `11-governance-and-risk.md` §2.
- **Architecture decision authority:** the owner, through ADRs.
- **Verification and acceptance authority:** the owner accepts; a reviewer independent of the implementer verifies. An implementing agent never certifies its own work.

### 3.5 Prohibited system behaviors

The system must never:

1. Execute a consequential action on the strength of model confidence or model text.
2. Report success from a request, API response or acknowledgement alone.
3. Retry a consequential action of unknown outcome before reconciling.
4. Reuse an approval after any approved parameter has changed.
5. Trust a client-supplied tenant identifier, role or permission.
6. Overwrite a historical decision or execution record.
7. Give an agent or model unrestricted tools or credentials.
8. Change production policy automatically from AI output or operator corrections.
9. Claim compliance, certification or readiness without the supporting assessment.

**Verification of each prohibition:** 1 forged model command rejected (TC-19); 2 no-effect simulation (TC-26); 3 lost-response simulation (TC-25); 4 parameter-tamper test (TC-22); 5 forged-tenant suite (TC-05); 6 update and delete fail (TC-28); 7 tool and credential access tests (TC-18, TC-27); 8 no write path from AI or corrections to policy (P13-W11); 9 release review of claims against evidence (TC-44).

### 3.6 Supported business responsibilities

Receive and track customer issues; identify the customer; answer from approved knowledge; assess eligibility; obtain approval; execute authorized operations; verify and communicate outcomes; keep evidence and corrections; report effectiveness; let tenant administrators configure within platform rules.

### 3.7 Requirements the constitution imposes

| Topic | Requirements |
|-------|--------------|
| Tenant isolation | SR-05, SR-15 |
| Execution and authorization | SR-07, SR-21 to SR-27 |
| Reliability and recovery | SR-24, SR-25, SR-37, SR-38 |
| Evidence and audit | SR-28, SR-43 |
| Privacy and retention | SR-17, SR-36, SR-41 |

## 4. Engineering laws and invariants

Status of enforcement for every row: **NOT_IMPLEMENTED**.

| ID | Law | Enforcement points | Verification | Phase |
|----|-----|--------------------|--------------|-------|
| INV-01 Tenant isolation | No actor reads, writes or infers another tenant's data | Request context, repositories, database row-level security, workers, caches, retrieval filters, exports | Adversarial two-tenant suite on every path, in CI | 5 |
| INV-02 AI containment | Model output cannot grant, authorize, approve, alter evidence or declare verification | Schema validation; gateway accepts only commands authorized by the policy boundary | A forged model-originated command is rejected | 13, 18 |
| INV-03 Deterministic authority | Every consequential action has a policy decision and authorization bound to exact parameters; missing or conflicting means deny | Policy engine, authorization service, gateway | Policy property tests; bypass and parameter-tamper tests | 15, 16 |
| INV-04 Durable execution | Consequential work has persisted state, idempotency, timeouts and an explicit unknown state | Workflow store, gateway, unique constraints | Crash, duplicate and lost-response injection | 17, 18 |
| INV-05 Outcome verification | "Verified" requires the evidence named in the resolution contract | State machine: only the verifier sets it | Acknowledged-without-effect simulation stays unverified | 18 |
| INV-06 Evidence integrity | Evidence is attributable, append-only, tamper-evident; corrections link to originals | Database privileges and triggers, hash chain, signed checkpoints | Update and delete fail; chain check detects tampering | 19 |
| INV-07 Data integrity | Invariants at the authoritative boundary; money is integer minor units with currency | Database constraints, types | Constraint tests; static check for floating point in money paths | 7 |
| INV-08 Failure containment | Bounded retries, queues and timeouts; no hidden states | Client wrappers, queue limits, stuck-work detection | Fault injection and load tests | 17, 27 |

## 5. System context and boundaries

```text
Customer ──channels──▶ ┌────────────────────┐ ◀── Tenant admin / agent / supervisor
Helpdesk ◀───────────▶ │    MilesResolve    │ ◀─▶ AI model providers (output untrusted)
Commerce ◀───────────▶ │ understand, decide,│ ◀─▶ Identity providers (OIDC/SAML)
Fulfillment/payments ◀▶│ execute, verify,   │ ◀─▶ Knowledge sources (content untrusted)
                       │ record             │
                       └────────────────────┘
```

**Inside:** intake, customer context, knowledge retrieval, recommendation, policy decision, approval, execution control, verification, evidence, analytics, administration.

**Outside:** order, payment, fulfillment and helpdesk systems of record; foundation models; tenant identity providers.

## 6. Stakeholders, actors, operational concept

| Actor | Role | Trust |
|-------|------|-------|
| End customer | Raises issues | Untrusted input |
| Support agent | Handles cases, approves within limits | Authenticated, scoped |
| Supervisor | Higher-limit approvals, emergency stop | Privileged, audited |
| Tenant administrator | Configures one tenant; never a platform administrator | Privileged within tenant |
| Platform operator | Runs the platform; no routine tenant-data access | Privileged, break-glass only |
| Auditor | Reads evidence | Read-only |
| Developer / partner | Builds connectors | Sandboxed |
| Workload identities | Services and workers | Authenticated, least privilege |
| External systems and models | Provide data and effects | Untrusted until verified |
| Project Owner | Approves baselines, gates, risk | Decision authority |
| Independent assurance | Phase 30 assessment | **Not yet appointed** |

**Operational concept (E-04 §11.1):** receive → identify customer → retrieve authorized context → analyse intent → retrieve knowledge → recommend → validate → evaluate policy → determine permitted action → obtain approval → execute → verify → record → communicate the verified outcome.

**Autonomy levels (E-05) mapped to directive §13**

| Level | Meaning | Directive step |
|-------|---------|----------------|
| L1 Observation | Read-only intelligence | 1 |
| L2 Recommendation | Copilot and drafts | 2, 3 |
| L3 Human-approved execution | A person approves each action | 4 |
| L4 Restricted autonomy | Low-risk, constrained | 5 |
| L5 Governed multi-step orchestration | Higher risk, explicit controls | 6 |

Directive step 7 (governed expansion) is the promotion rule between levels: evaluation evidence, policy approval, operational authorization, monitoring and rollback readiness. Model confidence never promotes.

## 7. Initial product scope and exclusions

**Scope:** order status and tracking, classification, routing and priority, product information, return eligibility, refund requests, missing and damaged delivery investigation, address changes before shipment, subscription support.

**First vertical slice (PROPOSED, OD-08):** (a) order-status inquiry, read-only, L1–L2; then (b) refund request with human approval, L3, against a Shopify **development store** only. Part (a) exercises identity, tenancy, ingestion and retrieval at low risk; part (b) exercises policy, approval, execution, verification and evidence.

**Excluded unless separately approved:** autonomous high-value refunds; unrestricted financial or account changes; unbounded AI tools; agent marketplaces; foundation-model training; helpdesk replacement; unverified autonomous legal or safety decisions; broad multi-industry expansion; voice infrastructure.

## 8. System quality attributes

| ID | Attribute | Scenario | Target |
|----|-----------|----------|--------|
| QA-1 | Security | Forged tenant ID on any path | Always refused |
| QA-2 | Integrity | Duplicate or concurrent request | One effect |
| QA-3 | Recoverability | Worker killed mid-action | Correct state after restart, no duplicate |
| QA-4 | Auditability | Auditor asks why a refund happened | Full chain from case ID |
| QA-5 | Availability | Model provider down | Humans can keep working; figure UNKNOWN |
| QA-6 | Performance | Peak interaction load | Latency and throughput UNKNOWN until volumes |
| QA-7 | Modifiability | Add a connector | No change to policy or case modules |
| QA-8 | Usability and accessibility | Agent approves an action | Sees exact parameters; WCAG 2.2 AA |

## 9. Operational environments

Local development, CI, staging and production, separated, with no production data or credentials outside production. Users work in a browser; customers reach the system through email, web chat, API and helpdesk channels. Provider sandboxes and development stores are used for integration testing.

## 10. Stakeholder needs

SN-1 to SN-8 are listed in `13-traceability.md`.
