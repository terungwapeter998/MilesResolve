# Requirements Traceability Matrix

| Field | Value |
|---|---|
| Document ID | P1-D24 |
| Version | 1.1 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | All |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded; 1.1 (2026-12-20): AMD-001 applied |

Deliverable 24; directive §16. Chain: objective → stakeholder need → requirement → program → phase → architecture responsibility → implementation component → verification case → evidence → acceptance decision. **Components and verification cases are unassigned**: no architecture is approved and no test exists. Acceptance criteria are stated with each requirement.

## Matrix

| Objective | Need | Requirement | Program | Phase | Architecture responsibility | Authority owner | Control (invariant) | Component / case | Method | Evidence artifact | Decision |
|---|---|---|---|---|---|---|---|---|---|---|---|
| OBJ-14 | SN-1 | MRS-MIS-001 | V | 20 | S8, case domain | Case | INV-009 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-08 | SN-4 | MRS-MIS-002 | IV | 16 | S7 | Authorization | INV-004 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-14 | SN-1 | MRS-MIS-003 | V | 20 | S8, case domain | Case | INV-008 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-12 | SN-2 | MRS-TEN-001 | II | 5 | S7 | Authorization | INV-001 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-17 | SN-8 | MRS-TEN-002 | II | 5 | S12 | Platform control | INV-019 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-12 | SN-8 | MRS-TEN-003 | II | 5 | S12 | Platform control | INV-019 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-11 | SN-6 | MRS-SEC-001 | II | 6 | identity module | Identity | INV-010 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-16 | SN-2 | MRS-SEC-002 | II | 6 | identity module | Identity | INV-002 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-16 | SN-2 | MRS-SEC-003 | II | 6 | S7 | Authorization | INV-002 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-01 | SN-1 | MRS-INT-001 | II | 8 | S1 | Interaction | INV-006 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-03 | SN-3 | MRS-SYS-001 | III | 10 | S1 | Interaction | INV-012 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-02 | SN-2 | MRS-DAT-001 | III | 9 | S2 | Identity and context | INV-013 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-02 | SN-1 | MRS-DAT-002 | IV | 16 | S7 | Deterministic policy | INV-013 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-03 | SN-3 | MRS-DAT-003 | III | 9 | S2 | Identity and context | INV-012 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-05 | SN-5 | MRS-GOV-001 | III | 11 | S4 | Knowledge governance | INV-014 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-05 | SN-2 | MRS-AI-001 | III | 11 | S4 | Knowledge governance | INV-014 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-16 | SN-7 | MRS-AI-002 | III | 12 | S5, tool registry | AI containment | INV-015 | Unassigned | Analysis | analysis report (none yet) | Not decided |
| OBJ-06 | SN-7 | MRS-AI-003 | III | 12 | S5, tool registry | AI containment | INV-003 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-06 | SN-3 | MRS-AI-004 | III | 13 | S6 | AI intelligence | INV-003 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-07 | SN-4 | MRS-AI-005 | III | 13 | S7 | Deterministic policy | INV-003 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-16 | SN-2 | MRS-AI-006 | III | 13 | S5, tool registry | AI containment | INV-015 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-06 | SN-8 | MRS-AI-007 | III | 14 | S6 | AI intelligence | INV-003 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-04 | SN-1 | MRS-AI-008 | III | 10 | S6 | AI intelligence | INV-003 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-07 | SN-6 | MRS-DEC-001 | IV | 15 | S7 | Deterministic policy | INV-004 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-07 | SN-4 | MRS-DEC-002 | IV | 15 | S7 | Deterministic policy | INV-003 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-07 | SN-4 | MRS-DEC-003 | IV | 15 | S7 | Deterministic policy | INV-017 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-08 | SN-4 | MRS-DEC-004 | IV | 16 | S7 | Authorization | INV-004 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-08 | SN-4 | MRS-DEC-005 | IV | 16 | S7 | Authorization | INV-005 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-08 | SN-4 | MRS-DEC-006 | IV | 16 | S7 | Authorization | INV-018 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-15 | SN-4 | MRS-DEC-007 | IV | 16 | S7 | Authorization | INV-016 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-09 | SN-7 | MRS-EXE-001 | IV | 17 | S8 | Workflow authority | INV-006 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-16 | SN-5 | MRS-INT-002 | V | 22 | S9 | Execution gateway | INV-015 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-09 | SN-1 | MRS-EXE-002 | IV | 18 | S9 | Execution gateway | INV-007 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-01 | SN-1 | MRS-INT-003 | II | 8 | S1 | Interaction | INV-007 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-10 | SN-1 | MRS-EXE-003 | IV | 18 | S9 verifier | Verification | INV-008 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-10 | SN-1 | MRS-EXE-004 | IV | 18 | S9 verifier | Verification | INV-009 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-11 | SN-6 | MRS-EVD-001 | IV | 19 | S10 | Evidence authority | INV-010 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-11 | SN-6 | MRS-EVD-002 | IV | 19 | S10 | Evidence authority | INV-011 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-11 | SN-6 | MRS-EVD-003 | IV | 19 | S9 | Execution gateway | INV-016 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-11 | SN-6 | MRS-EVD-004 | V | 21 | S10 | Evidence authority | INV-010 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-10 | SN-1 | MRS-UX-001 | V | 20 | S9 verifier | Verification | INV-020 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-13 | SN-3 | MRS-UX-002 | V | 21 | S8, case domain | Case | INV-003 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-18 | SN-8 | MRS-SYS-002 | V | 25 | S11 | Analytics | INV-012 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-17 | SN-5 | MRS-SYS-003 | V | 23 | S12 | Platform control | INV-002 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-17 | SN-8 | MRS-GOV-002 | V | 23 | S12 | Governance | INV-010 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-16 | SN-7 | MRS-SEC-004 | VI | 27 | S12 | Incident response | INV-001 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-15 | SN-7 | MRS-REL-001 | VI | 27 | S8 | Workflow authority | INV-006 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-16 | SN-2 | MRS-SEC-010 | II | 7 | platform security | Security | INV-001 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-16 | SN-7 | MRS-SEC-011 | II | 8 | S1 | Interaction | INV-002 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-08 | SN-4 | MRS-SEC-012 | II | 6 | identity module | Identity | INV-005 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-08 | SN-2 | MRS-SEC-013 | II | 6 | S7 | Authorization | INV-002 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-16 | SN-7 | MRS-SEC-014 | I | 4 | platform security | Security | INV-015 | Unassigned | Analysis | analysis report (none yet) | Not decided |
| OBJ-12 | SN-2 | MRS-TEN-010 | II | 5 | platform security | Security | INV-001 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-16 | SN-7 | MRS-INT-010 | V | 22 | S9 | Execution gateway | INV-015 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-16 | SN-7 | MRS-SEC-015 | I | 4 | platform security | Security | INV-015 | Unassigned | Analysis | analysis report (none yet) | Not decided |
| OBJ-11 | SN-6 | MRS-SEC-016 | IV | 19 | S10 | Evidence authority | INV-010 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-15 | SN-7 | MRS-SEC-017 | II | 8 | S12 | Platform control | INV-016 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-15 | SN-8 | MRS-REL-010 | VI | 27 | S12 | Operations | INV-016 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-15 | SN-7 | MRS-REL-011 | VI | 27 | S12 | Operations | INV-016 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-15 | SN-7 | MRS-REL-012 | IV | 17 | S8 | Workflow authority | INV-006 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-15 | SN-8 | MRS-REL-013 | VI | 27 | S12 | Operations | INV-006 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-09 | SN-7 | MRS-REL-014 | IV | 17 | S8 | Workflow authority | INV-007 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-15 | SN-6 | MRS-REL-015 | VI | 27 | S12 | Operations | INV-012 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-09 | SN-7 | MRS-REL-016 | IV | 17 | S8 | Workflow authority | INV-006 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-15 | SN-7 | MRS-REL-017 | VI | 27 | S12 | Operations | INV-016 | Unassigned | Analysis | analysis report (none yet) | Not decided |
| OBJ-01 | SN-1 | MRS-OPS-010 | VI | 27 | S12 | Operations | INV-006 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-13 | SN-3 | MRS-OPS-011 | VI | 27 | S12 | Operations | INV-016 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-13 | SN-3 | MRS-OPS-012 | III | 9 | S12 | Operations | INV-016 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-05 | SN-3 | MRS-OPS-013 | III | 11 | S12 | Operations | INV-014 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-09 | SN-1 | MRS-OPS-014 | IV | 17 | S12 | Operations | INV-006 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-13 | SN-3 | MRS-UX-010 | V | 21 | experience plane | Experience | INV-016 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-18 | SN-8 | MRS-OPS-015 | V | 25 | S11 | Analytics | INV-016 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-15 | SN-8 | MRS-SYS-010 | VI | 27 | S12 | Operations | INV-016 | Unassigned | Analysis | analysis report (none yet) | Not decided |
| OBJ-17 | SN-7 | MRS-SYS-011 | I | 2 | module rules | Architecture | INV-003 | Unassigned | Analysis | analysis report (none yet) | Not decided |
| OBJ-17 | SN-8 | MRS-GOV-010 | I | 4 | S12 | Governance | INV-010 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-17 | SN-5 | MRS-SYS-012 | I | 2 | module rules | Architecture | INV-012 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-15 | SN-7 | MRS-DAT-010 | II | 7 | owning module | Owning domain | INV-012 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-17 | SN-5 | MRS-GOV-011 | V | 23 | S12 | Platform control | INV-010 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-16 | SN-7 | MRS-SEC-018 | I | 4 | platform security | Security | INV-015 | Unassigned | Analysis | analysis report (none yet) | Not decided |
| OBJ-17 | SN-6 | MRS-GOV-012 | I | 4 | S12 | Governance | INV-020 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-15 | SN-7 | MRS-OPS-016 | VI | 27 | S12 | Operations | INV-016 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-15 | SN-7 | MRS-OPS-020 | I | 4 | S12 | Operations | INV-010 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-15 | SN-7 | MRS-OPS-021 | VI | 27 | S12 | Operations | INV-001 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-16 | SN-2 | MRS-SEC-019 | I | 4 | platform security | Security | INV-001 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-13 | SN-3 | MRS-UX-011 | V | 21 | experience plane | Experience | INV-004 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-13 | SN-4 | MRS-UX-012 | V | 21 | experience plane | Experience | INV-008 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-10 | SN-3 | MRS-UX-013 | V | 21 | experience plane | Experience | INV-020 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-13 | SN-4 | MRS-UX-014 | V | 21 | experience plane | Experience | INV-003 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-13 | SN-3 | MRS-UX-015 | V | 21 | experience plane | Experience | INV-020 | Unassigned | Analysis | analysis report (none yet) | Not decided |
| OBJ-13 | SN-3 | MRS-UX-016 | V | 21 | experience plane | Experience | INV-020 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-11 | SN-6 | MRS-UX-017 | V | 21 | experience plane | Experience | INV-001 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-16 | SN-2 | MRS-GOV-020 | II | 7 | S12 privacy controls | Privacy | INV-001 | Unassigned | Analysis | analysis report (none yet) | Not decided |
| OBJ-16 | SN-2 | MRS-GOV-021 | III | 12 | S12 privacy controls | Privacy | INV-001 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-16 | SN-2 | MRS-GOV-022 | II | 6 | S12 privacy controls | Privacy | INV-001 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-17 | SN-2 | MRS-GOV-023 | VI | 26 | S12 privacy controls | Privacy | INV-011 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-17 | SN-2 | MRS-GOV-024 | VI | 26 | S12 privacy controls | Privacy | INV-011 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-17 | SN-2 | MRS-GOV-025 | V | 24 | S12 privacy controls | Privacy | INV-020 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-16 | SN-2 | MRS-GOV-026 | II | 8 | S12 privacy controls | Privacy | INV-001 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-17 | SN-5 | MRS-GOV-027 | VII | 29 | S12 privacy controls | Privacy | INV-001 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-17 | SN-6 | MRS-GOV-028 | VI | 26 | S12 privacy controls | Privacy | INV-010 | Unassigned | Inspection | signed inspection record (none yet) | Not decided |
| OBJ-08 | SN-4 | MRS-DEC-008 | IV | 16 | S7 | Authorization | INV-004 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-08 | SN-4 | MRS-DEC-009 | IV | 16 | S7 | Authorization | INV-005 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-12 | SN-2 | MRS-SEC-020 | II | 6 | platform security | Security | INV-001 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-15 | SN-6 | MRS-REL-018 | VI | 27 | S12 | Operations | INV-011 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-10 | SN-7 | MRS-EXE-005 | IV | 18 | S9 | Execution gateway | INV-008 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-14 | SN-1 | MRS-MIS-004 | V | 20 | S8, case domain | Case | INV-009 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-17 | SN-6 | MRS-GOV-029 | VI | 26 | S12 privacy controls | Privacy | INV-011 | Unassigned | Test | CI test report (none yet) | Not decided |
| OBJ-16 | SN-2 | MRS-GOV-030 | II | 7 | S10 | Evidence authority | INV-011 | Unassigned | Analysis | analysis report (none yet) | Not decided |
| OBJ-17 | SN-8 | MRS-TEN-011 | II | 5 | S12 | Platform control | INV-019 | Unassigned | Demonstration | demonstration record (none yet) | Not decided |
| OBJ-18 | SN-8 | MRS-SYS-013 | VI | 28 | S12 | Platform control | INV-012 | Unassigned | Test | CI test report (none yet) | Not decided |

## Objective coverage

| Objective | Requirements |
|---|---|
| OBJ-01 | MRS-INT-001, MRS-INT-003, MRS-OPS-010 |
| OBJ-02 | MRS-DAT-001, MRS-DAT-002 |
| OBJ-03 | MRS-SYS-001, MRS-DAT-003 |
| OBJ-04 | MRS-AI-008 |
| OBJ-05 | MRS-GOV-001, MRS-AI-001, MRS-OPS-013 |
| OBJ-06 | MRS-AI-003, MRS-AI-004, MRS-AI-007 |
| OBJ-07 | MRS-AI-005, MRS-DEC-001, MRS-DEC-002, MRS-DEC-003 |
| OBJ-08 | MRS-MIS-002, MRS-DEC-004, MRS-DEC-005, MRS-DEC-006, MRS-SEC-012, MRS-SEC-013, MRS-DEC-008, MRS-DEC-009 |
| OBJ-09 | MRS-EXE-001, MRS-EXE-002, MRS-REL-014, MRS-REL-016, MRS-OPS-014 |
| OBJ-10 | MRS-EXE-003, MRS-EXE-004, MRS-UX-001, MRS-UX-013, MRS-EXE-005 |
| OBJ-11 | MRS-SEC-001, MRS-EVD-001, MRS-EVD-002, MRS-EVD-003, MRS-EVD-004, MRS-SEC-016, MRS-UX-017 |
| OBJ-12 | MRS-TEN-001, MRS-TEN-003, MRS-TEN-010, MRS-SEC-020 |
| OBJ-13 | MRS-UX-002, MRS-OPS-011, MRS-OPS-012, MRS-UX-010, MRS-UX-011, MRS-UX-012, MRS-UX-014, MRS-UX-015, MRS-UX-016 |
| OBJ-14 | MRS-MIS-001, MRS-MIS-003, MRS-MIS-004 |
| OBJ-15 | MRS-DEC-007, MRS-REL-001, MRS-SEC-017, MRS-REL-010, MRS-REL-011, MRS-REL-012, MRS-REL-013, MRS-REL-015, MRS-REL-017, MRS-SYS-010, MRS-DAT-010, MRS-OPS-016, MRS-OPS-020, MRS-OPS-021, MRS-REL-018 |
| OBJ-16 | MRS-SEC-002, MRS-SEC-003, MRS-AI-002, MRS-AI-006, MRS-INT-002, MRS-SEC-004, MRS-SEC-010, MRS-SEC-011, MRS-SEC-014, MRS-INT-010, MRS-SEC-015, MRS-SEC-018, MRS-SEC-019, MRS-GOV-020, MRS-GOV-021, MRS-GOV-022, MRS-GOV-026, MRS-GOV-030 |
| OBJ-17 | MRS-TEN-002, MRS-SYS-003, MRS-GOV-002, MRS-SYS-011, MRS-GOV-010, MRS-SYS-012, MRS-GOV-011, MRS-GOV-012, MRS-GOV-023, MRS-GOV-024, MRS-GOV-025, MRS-GOV-027, MRS-GOV-028, MRS-GOV-029, MRS-TEN-011 |
| OBJ-18 | MRS-SYS-002, MRS-OPS-015, MRS-SYS-013 |

## Invariant coverage

| Invariant | Requirements |
|---|---|
| INV-001 | MRS-TEN-001, MRS-SEC-004, MRS-SEC-010, MRS-TEN-010, MRS-OPS-021, MRS-SEC-019, MRS-UX-017, MRS-GOV-020, MRS-GOV-021, MRS-GOV-022, MRS-GOV-026, MRS-GOV-027, MRS-SEC-020 |
| INV-002 | MRS-SEC-002, MRS-SEC-003, MRS-SYS-003, MRS-SEC-011, MRS-SEC-013 |
| INV-003 | MRS-AI-003, MRS-AI-004, MRS-AI-005, MRS-AI-007, MRS-AI-008, MRS-DEC-002, MRS-UX-002, MRS-SYS-011, MRS-UX-014 |
| INV-004 | MRS-MIS-002, MRS-DEC-001, MRS-DEC-004, MRS-UX-011, MRS-DEC-008 |
| INV-005 | MRS-DEC-005, MRS-SEC-012, MRS-DEC-009 |
| INV-006 | MRS-INT-001, MRS-EXE-001, MRS-REL-001, MRS-REL-012, MRS-REL-013, MRS-REL-016, MRS-OPS-010, MRS-OPS-014 |
| INV-007 | MRS-EXE-002, MRS-INT-003, MRS-REL-014 |
| INV-008 | MRS-MIS-003, MRS-EXE-003, MRS-UX-012, MRS-EXE-005 |
| INV-009 | MRS-MIS-001, MRS-EXE-004, MRS-MIS-004 |
| INV-010 | MRS-SEC-001, MRS-EVD-001, MRS-EVD-004, MRS-GOV-002, MRS-SEC-016, MRS-GOV-010, MRS-GOV-011, MRS-OPS-020, MRS-GOV-028 |
| INV-011 | MRS-EVD-002, MRS-GOV-023, MRS-GOV-024, MRS-REL-018, MRS-GOV-029, MRS-GOV-030 |
| INV-012 | MRS-SYS-001, MRS-DAT-003, MRS-SYS-002, MRS-REL-015, MRS-SYS-012, MRS-DAT-010, MRS-SYS-013 |
| INV-013 | MRS-DAT-001, MRS-DAT-002 |
| INV-014 | MRS-GOV-001, MRS-AI-001, MRS-OPS-013 |
| INV-015 | MRS-AI-002, MRS-AI-006, MRS-INT-002, MRS-SEC-014, MRS-INT-010, MRS-SEC-015, MRS-SEC-018 |
| INV-016 | MRS-DEC-007, MRS-EVD-003, MRS-SEC-017, MRS-REL-010, MRS-REL-011, MRS-REL-017, MRS-OPS-011, MRS-OPS-012, MRS-UX-010, MRS-OPS-015, MRS-SYS-010, MRS-OPS-016 |
| INV-017 | MRS-DEC-003 |
| INV-018 | MRS-DEC-006 |
| INV-019 | MRS-TEN-002, MRS-TEN-003, MRS-TEN-011 |
| INV-020 | MRS-UX-001, MRS-GOV-012, MRS-UX-013, MRS-UX-015, MRS-UX-016, MRS-GOV-025 |
