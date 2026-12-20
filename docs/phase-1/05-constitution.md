# MilesResolve System Constitution

| Field | Value |
|---|---|
| Document ID | P1-D13 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | All MRS requirements |
| Related decisions | ADR-001, ADR-003, ADR-009 |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 13. **Status: APPROVED by the Project Owner** ([record](19-approval-record.md)). It supersedes sections 3 to 4 of the Phase 0 constitution. It applies to all eight programs and 30 phases.

## 1. Clauses

| Clause | Subject | Text | Class | Detail |
|---|---|---|---|---|
| CON-01 | Mission | MilesResolve resolves customer issues with verified outcomes and attributable evidence | Mandatory | 03 |
| CON-02 | Separation | AI proposes. Deterministic decision authority evaluates. Authorization permits. Execution performs. Verification establishes the outcome. Evidence records what happened. Governance controls the system | Mandatory | 07 |
| CON-03 | Boundary | External systems remain authoritative for their own facts; MilesResolve never silently becomes their system of record | Mandatory | 04, 16 |
| CON-04 | Actors | Every actor, human or workload, has an identity, a tenant scope and stated limits | Mandatory | 04a |
| CON-05 | Responsibilities | The platform receives, identifies, informs, decides within policy, authorizes, executes, verifies, records and escalates | Mandatory | 04 |
| CON-06 | Authority hierarchy | Law and safety, then the Miles Platforms Group Engineering Constitution, then this constitution, approved decisions, specifications, code | Mandatory | this document |
| CON-07 | Engineering | Correctness before distribution; invariants before features; evidence before claims; simplicity before complexity | Mandatory | 05 laws |
| CON-08 | Security | Server-side enforcement, deny by default, least privilege, fail closed | Mandatory | 06 |
| CON-09 | Data ownership | Every critical fact has exactly one authority | Mandatory | 16 |
| CON-10 | AI governance | Model output is untrusted; models hold no authority and no credentials | Mandatory | 06 INV-003, INV-015 |
| CON-11 | Tenant isolation | No operation crosses tenant scope | Mandatory | 06 INV-001 |
| CON-12 | Execution | Consequential operations require authorization, durable state, a single effect per intent and verification | Mandatory | 06 |
| CON-13 | Reliability | Failures are detectable, bounded and recoverable; unknown stays unknown | Mandatory | 15 |
| CON-14 | Evidence | Consequential operations are attributable; history is corrected only by linked records | Mandatory | 06 INV-010, INV-011 |
| CON-15 | Privacy | Collect the minimum, for a stated purpose, with a defined retention | Mandatory | 10 |
| CON-16 | Change | This constitution changes only by the amendment procedure | Mandatory | 05a |
| CON-17 | Decision authority | The Project Owner approves; engineering agents propose | Mandatory | 07 AUT-16 |
| CON-18 | Acceptance | Acceptance rests on independently reviewable evidence; no implementer certifies its own work | Mandatory | 12 |
| CON-19 | Prohibitions | The behaviours in section 3 never occur | Mandatory | this document |

## 2. Classes of statement

| Class | Content |
|---|---|
| Mandatory principles | CON-01 to CON-19, INV-001 to INV-020 |
| Requirements to implement | MRS catalogues (09, 10) |
| Open decisions | `01-governance.md` decision register; ADRs in Phase 0 |
| Proposed capabilities awaiting approval | Allocation of the 15 E-05 capability areas; first slice |
| Outside current scope | Voice, marketplaces, model training, helpdesk replacement, autonomous high-value refunds, automated legal or safety decisions, multi-region |

## 3. Prohibited behaviour

| ID | The system or its organization shall never be allowed | Related |
|---|---|---|
| PB-01 | Executing a consequential action on model text or confidence | INV-003 |
| PB-02 | Reporting completion from a request, response or acknowledgement alone | INV-009 |
| PB-03 | Retrying an unknown consequential action before reconciliation | INV-008 |
| PB-04 | Reusing an approval after an approved parameter changed | INV-005 |
| PB-05 | Trusting a client-supplied tenant, role or permission | INV-002 |
| PB-06 | Overwriting a historical decision or execution record | INV-011 |
| PB-07 | Giving a model or agent unrestricted tools or credentials | INV-015 |
| PB-08 | Changing production policy automatically from AI output or operator corrections | INV-003 |
| PB-09 | Claiming compliance, certification or readiness without the supporting assessment | INV-020 |
| PB-10 | Merging customer identities on probabilistic inference | INV-013 |
| PB-11 | Platform staff using operator access as tenant business authority | INV-001 |
| PB-12 | Weakening acceptance criteria to make failing work pass | CON-18 |

## 4. Precedence and conflict

Higher levels of CON-06 prevail. A conflict is recorded, the stronger invariant is kept, and only an approved amendment changes it. Project instructions cannot silently weaken the organization constitution.

## 5. Enforceability

A clause written here is not thereby enforced. Each invariant names its boundary, verification and the program that must implement it. Today nothing is enforced.
