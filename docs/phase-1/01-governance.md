# Execution Charter, Scope and Authority, Risk and Decision Register

| Field | Value |
|---|---|
| Document ID | P1-D01, D03, D04 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | All |
| Related decisions | ADR-009 |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverables 1, 3 and 4.

## 1. Execution charter

**Phase:** Program I, Phase 1. **Objective:** an authoritative, testable, governable constitution, mission, operational concept and requirements baseline. **Authority:** Project Owner directive (00). **Executor:** one AI engineering agent applying the council roles as review disciplines, not as separate people. **Exit:** gates 1.1 to 1.12. **Independent review:** required and not yet performed.

| Council discipline | Where applied |
|---|---|
| Systems, software, enterprise, distributed architects | 04, 05, 07, 15 |
| Data, database, tenant architects | 16, 06 |
| Security, zero trust, privacy | 06, 07, 10 |
| AI, decision, workflow, API architects | 07, 08, 14 |
| Reliability, safety, requirements, verification | 08, 09, 10, 12, 15 |
| Adversarial and data integrity reviewers | 13, as self-review only |

## 2. Scope and authority

**Authorized:** validate Phase 0; formalize mission, constitution, responsibilities, concepts, actors, requirements, invariants, acceptance, traceability; record open decisions; non-destructive analysis.

**Not authorized:** platform or program II to VIII implementation; schema, infrastructure, integration or behaviour changes; autonomous financial execution; AI business authority; release; certification.

**Performed:** documentation under `docs/phase-1/`, and a supersession note on three Phase 0 documents. No application code exists or was added.

## 3. Stop conditions (directive §22)

As found while drafting. Owner approvals asked for below were given with the Phase 1 baseline, except the ADR-009 decision (SF-10).

### SF-01: condition 1

- **Condition:** 1 Phase 0 artifacts missing or unverifiable
- **State:** Not triggered
- **Evidence:** Artifacts present and inspected (02)
- **Affected requirement or invariant:** None
- **Impact:** None
- **Severity:** Low
- **Proposed resolution:** None
- **Approval required:** None
- **Can continue safely:** Yes

### SF-02: condition 2

- **Condition:** 2 Required governing baseline not approved
- **State:** Not triggered
- **Evidence:** Owner approval of Phase 0 recorded in docs/phase-0/19-approval-record.md
- **Affected requirement or invariant:** None
- **Impact:** None
- **Severity:** Low
- **Proposed resolution:** None
- **Approval required:** None
- **Can continue safely:** Yes

### SF-03: condition 3

- **Condition:** 3 Mission conflicts with approved direction
- **State:** Not triggered
- **Evidence:** Mission matches E-04 and E-05 direction
- **Affected requirement or invariant:** MRS-MIS
- **Impact:** None
- **Severity:** Low
- **Proposed resolution:** None
- **Approval required:** None
- **Can continue safely:** Yes

### SF-04: condition 4

- **Condition:** 4 Responsibility without authority
- **State:** Not triggered
- **Evidence:** 16 authorities in 07
- **Affected requirement or invariant:** None
- **Impact:** None
- **Severity:** Low
- **Proposed resolution:** None
- **Approval required:** None
- **Can continue safely:** Yes

### SF-05: condition 5

- **Condition:** 5 Consequential action without deterministic authorization
- **State:** Not triggered
- **Evidence:** One path, INV-004
- **Affected requirement or invariant:** INV-004
- **Impact:** None at design level
- **Severity:** Low
- **Proposed resolution:** Verify in Program IV
- **Approval required:** None
- **Can continue safely:** Yes

### SF-06: condition 6

- **Condition:** 6 Ambiguous tenant and platform boundaries
- **State:** Not triggered
- **Evidence:** 07 section 3
- **Affected requirement or invariant:** INV-001
- **Impact:** None
- **Severity:** Low
- **Proposed resolution:** Approve exceptional access rule
- **Approval required:** Owner
- **Can continue safely:** Yes

### SF-07: condition 7

- **Condition:** 7 External data ownership cannot be established
- **State:** Resolved: split approved (P1-DEC-04)
- **Evidence:** Case versus ticket status; candidate systems unconfirmed
- **Affected requirement or invariant:** MRS-MIS-001
- **Impact:** Competing status risk
- **Severity:** Medium
- **Proposed resolution:** Approve split in 16
- **Approval required:** Owner
- **Can continue safely:** Yes

### SF-08: condition 8

- **Condition:** 8 Critical requirements not testable
- **State:** Not triggered
- **Evidence:** All have method and criteria
- **Affected requirement or invariant:** None
- **Impact:** Numeric targets pending
- **Severity:** Low
- **Proposed resolution:** Baselines
- **Approval required:** Owner later
- **Can continue safely:** Yes

### SF-09: condition 9

- **Condition:** 9 Mission needs unapproved capability
- **State:** Not triggered
- **Evidence:** Scope matches proposals
- **Affected requirement or invariant:** None
- **Impact:** None
- **Severity:** Low
- **Proposed resolution:** None
- **Approval required:** None
- **Can continue safely:** Yes

### SF-10: condition 10

- **Condition:** 10 Invariant conflicts with approved decision
- **State:** OPEN
- **Evidence:** Append-only evidence in E-04 against erasure
- **Affected requirement or invariant:** INV-011, MRS-GOV-024
- **Impact:** Design cost if late
- **Severity:** High
- **Proposed resolution:** Decide ADR-009 before Phase 7
- **Approval required:** Owner
- **Can continue safely:** Yes for Phase 1

### SF-11: condition 11

- **Condition:** 11 Proposed requirement weakens a boundary
- **State:** Not triggered
- **Evidence:** One fail-open case creates no external effect
- **Affected requirement or invariant:** MRS-REL-011
- **Impact:** None if approved
- **Severity:** Low
- **Proposed resolution:** Approve P1-DEC-05
- **Approval required:** Owner
- **Can continue safely:** Yes

### SF-12: condition 12

- **Condition:** 12 Scenario depends on unapproved integration
- **State:** TRIGGERED
- **Evidence:** Scenarios 1, 3, 5, 6 assume commerce and payment connectors
- **Affected requirement or invariant:** MRS-INT-002
- **Impact:** Behaviour unproven
- **Severity:** Medium
- **Proposed resolution:** Treat as candidates; approve before build
- **Approval required:** Owner
- **Can continue safely:** Yes: specification only

### SF-13: condition 13

- **Condition:** 13 Evidence cannot support an architectural assertion
- **State:** OPEN
- **Evidence:** Provider read-back and idempotency unverified
- **Affected requirement or invariant:** MRS-EXE-002, MRS-EXE-004
- **Impact:** Some actions may not be automatable
- **Severity:** High
- **Proposed resolution:** Spike before Phase 18
- **Approval required:** None now
- **Can continue safely:** Yes

### SF-14: condition 14

- **Condition:** 14 Completion needs unauthorized implementation
- **State:** Not triggered
- **Evidence:** Documents only
- **Affected requirement or invariant:** None
- **Impact:** None
- **Severity:** Low
- **Proposed resolution:** None
- **Approval required:** None
- **Can continue safely:** Yes

### SF-15: condition 15

- **Condition:** 15 Criteria weakened to appear complete
- **State:** Not triggered
- **Evidence:** Gates reported as BLOCKED where unmet
- **Affected requirement or invariant:** None
- **Impact:** None
- **Severity:** Low
- **Proposed resolution:** None
- **Approval required:** None
- **Can continue safely:** Yes

## 4. Decision register

Approved with the Phase 1 baseline ([record](19-approval-record.md)): P1-DEC-01, 02, 04, 05, 06 and 07. **Later outcomes** for P1-DEC-08 and ADR-009, and what remains open, are in [20-blocker-resolution.md](20-blocker-resolution.md).

| ID | Decision | Recommendation | Needed by |
|---|---|---|---|
| P1-DEC-01 | Approve the mission statement and 18 objectives | Approve | Phase 1 exit |
| P1-DEC-02 | Approve the constitution, laws, invariants and amendment procedure | Approve after independent review | Phase 1 exit |
| P1-DEC-03 | Name independent architecture and security reviewers | Required | Gate 1.11 |
| P1-DEC-04 | Case versus helpdesk ticket authority split | Approve | Phase 7 |
| P1-DEC-05 | Fail-open exception for internal case work during helpdesk outage | Approve | Phase 8 |
| P1-DEC-06 | Exceptional access rule: two persons, at most 8 hours | Approve | Phase 6 |
| P1-DEC-07 | Fact sources: claims may satisfy eligibility only when named with limits | Approve | Phase 15 |
| P1-DEC-08 | Phase 0 open decisions OD-01 to OD-11 | Decide | Program I |

## 5. Risks

Phase 0 risks R-01 to R-12 remain.

| ID | Risk | Likelihood | Impact | Treatment |
|---|---|---|---|---|
| P1-R-01 | Requirements volume exceeds build capacity | High | High | Sequence by the first slice |
| P1-R-02 | One author for baseline and review | High | High | P1-DEC-03 |
| P1-R-03 | Targets never set, so quality claims stay untested | Medium | High | Baseline plan in 12 |
| P1-R-04 | Legal duties differ from assumptions | Medium | High | OD-09 |
| P1-R-05 | Providers cannot support verification or idempotency | Medium | High | Spike; restrict automation |
