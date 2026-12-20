# Constitutional Engineering Laws

| Field | Value |
|---|---|
| Document ID | P1-D14 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | Via invariants |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 14; directive §11 and §12 of Phase 1. Each law is made testable by the named invariants.

| Law | Statement | Invariants |
|---|---|---|
| LAW-01 | Tenant isolation is enforced at every authoritative server boundary | INV-001, INV-002 |
| LAW-02 | AI output is untrusted input | INV-003, INV-015 |
| LAW-03 | Consequential actions pass deterministic decision and authorization boundaries | INV-004, INV-005, INV-017, INV-018 |
| LAW-04 | Consequential execution is durable, observable and recoverable; no exactly-once promise without provider guarantee | INV-006, INV-007, INV-016 |
| LAW-05 | Acceptance is not completion; uncertainty is preserved | INV-008, INV-009, INV-020 |
| LAW-06 | Evidence is attributable and tamper-resistant; corrections link | INV-010, INV-011 |
| LAW-07 | Invariants are enforced where authority lives; money is never binary floating point | INV-012 |
| LAW-08 | Failure is contained and bounded: no retry storms, unbounded queues or hidden states | INV-016 |
| LAW-09 | Identity and knowledge are trusted only with evidence and permission | INV-013, INV-014 |
| LAW-10 | Lifecycle state governs access and execution | INV-019 |
