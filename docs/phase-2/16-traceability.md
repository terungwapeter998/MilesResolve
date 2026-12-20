# Architecture Requirements Traceability Matrix

| Field | Value |
|---|---|
| Document ID | P2-D46 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | All MRS |
| Related decisions | See 17-adrs.md |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 46. Requirement → driver → decision → context → subsystem → enforcement → phase. Nothing is implemented.

## Matrix

| AR | Requirement | Driver | ADR | Context | Subsystem | Fitness function | Program, phase | Invariant |
|---|---|---|---|---|---|---|---|---|
| AR-001 | MRS-AI-001 | AD-05 | ADR-020 | BC-06 | S2 S4 | FF-05 FF-15 | III, 11 | INV-014 |
| AR-002 | MRS-AI-002 | AD-03 | ADR-022 | BC-07 | S5 S6 | FF-03 FF-14 | III, 12 | INV-015 |
| AR-003 | MRS-AI-003 | AD-03 | ADR-022 | BC-07 | S5 S6 | FF-03 FF-14 | III, 12 | INV-003 |
| AR-004 | MRS-AI-004 | AD-03 | ADR-022 | BC-08 | S5 S6 | FF-03 FF-14 | III, 13 | INV-003 |
| AR-005 | MRS-AI-005 | AD-03 | ADR-022 | BC-09 | S5 S6 | FF-03 FF-14 | III, 13 | INV-003 |
| AR-006 | MRS-AI-006 | AD-03 | ADR-022 | BC-08 | S5 S6 | FF-03 FF-14 | III, 13 | INV-015 |
| AR-007 | MRS-AI-007 | AD-03 | ADR-022 | BC-08 | S5 S6 | FF-03 FF-14 | III, 14 | INV-003 |
| AR-008 | MRS-AI-008 | AD-03 | ADR-022 | BC-08 | S5 S6 | FF-03 FF-14 | III, 10 | INV-003 |
| AR-009 | MRS-DAT-001 | AD-04 | ADR-020 | BC-04 | S2 | FF-04 | III, 9 | INV-013 |
| AR-010 | MRS-DAT-002 | AD-04 | ADR-020 | BC-09 | S2 | FF-04 | IV, 16 | INV-013 |
| AR-011 | MRS-DAT-003 | AD-05 | ADR-020 | BC-04 | S2 S4 | FF-05 FF-15 | III, 9 | INV-012 |
| AR-012 | MRS-DAT-010 | AD-05 | ADR-020 | Each owner | S2 S4 | FF-05 FF-15 | II, 7 | INV-012 |
| AR-013 | MRS-DEC-001 | AD-02 | ADR-023 | BC-09 | S7 | FF-04 FF-08 | IV, 15 | INV-004 |
| AR-014 | MRS-DEC-002 | AD-02 | ADR-023 | BC-09 | S7 | FF-04 FF-08 | IV, 15 | INV-003 |
| AR-015 | MRS-DEC-003 | AD-02 | ADR-023 | BC-09 | S7 | FF-04 FF-08 | IV, 15 | INV-017 |
| AR-016 | MRS-DEC-004 | AD-02 | ADR-023 | BC-09 | S7 | FF-04 FF-08 | IV, 16 | INV-004 |
| AR-017 | MRS-DEC-005 | AD-02 | ADR-023 | BC-09 | S7 | FF-04 FF-08 | IV, 16 | INV-005 |
| AR-018 | MRS-DEC-006 | AD-02 | ADR-023 | BC-09 | S7 | FF-04 FF-08 | IV, 16 | INV-018 |
| AR-019 | MRS-DEC-007 | AD-02 | ADR-023 | BC-09 | S7 | FF-04 FF-08 | IV, 16 | INV-016 |
| AR-020 | MRS-DEC-008 | AD-02 | ADR-023 | BC-09 | S7 | FF-04 FF-08 | IV, 16 | INV-004 |
| AR-021 | MRS-DEC-009 | AD-02 | ADR-023 | BC-09 | S7 | FF-04 FF-08 | IV, 16 | INV-005 |
| AR-022 | MRS-EVD-001 | AD-08 | ADR-025 | BC-13 | S10 | FF-26 | IV, 19 | INV-010 |
| AR-023 | MRS-EVD-002 | AD-08 | ADR-025 | BC-13 | S10 | FF-26 | IV, 19 | INV-011 |
| AR-024 | MRS-EVD-003 | AD-08 | ADR-025 | BC-11 | S10 | FF-26 | IV, 19 | INV-016 |
| AR-025 | MRS-EVD-004 | AD-08 | ADR-025 | BC-13 | S10 | FF-26 | V, 21 | INV-010 |
| AR-026 | MRS-EXE-001 | AD-06 | ADR-024 | BC-10 | S8 S9 | FF-16 FF-20 FF-22 FF-23 | IV, 17 | INV-006 |
| AR-027 | MRS-EXE-002 | AD-06 | ADR-024 | BC-11 | S8 S9 | FF-16 FF-20 FF-22 FF-23 | IV, 18 | INV-007 |
| AR-028 | MRS-EXE-003 | AD-07 | ADR-024 | BC-11 | S9 | FF-21 | IV, 18 | INV-008 |
| AR-029 | MRS-EXE-004 | AD-07 | ADR-024 | BC-11 | S9 | FF-21 | IV, 18 | INV-009 |
| AR-030 | MRS-EXE-005 | AD-06 | ADR-024 | BC-11 | S8 S9 | FF-16 FF-20 FF-22 FF-23 | IV, 18 | INV-008 |
| AR-031 | MRS-GOV-001 | AD-05 | ADR-020 | BC-06 | S2 S4 | FF-05 FF-15 | III, 11 | INV-014 |
| AR-032 | MRS-GOV-002 | AD-15 | ADR-029 | BC-15 | S12 | FF-01 FF-02 FF-06 FF-19 | V, 23 | INV-010 |
| AR-033 | MRS-GOV-010 | AD-15 | ADR-029 | BC-15 | S12 | FF-01 FF-02 FF-06 FF-19 | I, 4 | INV-010 |
| AR-034 | MRS-GOV-011 | AD-15 | ADR-029 | BC-01 | S12 | FF-01 FF-02 FF-06 FF-19 | V, 23 | INV-010 |
| AR-035 | MRS-GOV-012 | AD-15 | ADR-029 | BC-15 | S12 | FF-01 FF-02 FF-06 FF-19 | I, 4 | INV-020 |
| AR-036 | MRS-GOV-020 | AD-10 | ADR-009 | BC-15 | S10 S12 | FF-10 | II, 7 | INV-001 |
| AR-037 | MRS-GOV-021 | AD-10 | ADR-009 | BC-15 | S10 S12 | FF-10 | III, 12 | INV-001 |
| AR-038 | MRS-GOV-022 | AD-10 | ADR-009 | BC-15 | S10 S12 | FF-10 | II, 6 | INV-001 |
| AR-039 | MRS-GOV-023 | AD-10 | ADR-009 | BC-15 | S10 S12 | FF-10 | VI, 26 | INV-011 |
| AR-040 | MRS-GOV-024 | AD-10 | ADR-009 | BC-15 | S10 S12 | FF-10 | VI, 26 | INV-011 |
| AR-041 | MRS-GOV-025 | AD-10 | ADR-009 | BC-15 | S10 S12 | FF-10 | V, 24 | INV-020 |
| AR-042 | MRS-GOV-026 | AD-10 | ADR-009 | BC-15 | S10 S12 | FF-10 | II, 8 | INV-001 |
| AR-043 | MRS-GOV-027 | AD-10 | ADR-009 | BC-15 | S10 S12 | FF-10 | VII, 29 | INV-001 |
| AR-044 | MRS-GOV-028 | AD-10 | ADR-009 | BC-15 | S10 S12 | FF-10 | VI, 26 | INV-010 |
| AR-045 | MRS-GOV-029 | AD-08 | ADR-025 | BC-15 | S10 | FF-26 | VI, 26 | INV-011 |
| AR-046 | MRS-GOV-030 | AD-08 | ADR-025 | BC-13 | S10 | FF-26 | II, 7 | INV-011 |
| AR-047 | MRS-INT-001 | AD-06 | ADR-024 | BC-03 | S8 S9 | FF-16 FF-20 FF-22 FF-23 | II, 8 | INV-006 |
| AR-048 | MRS-INT-002 | AD-16 | ADR-026 | BC-12 | S9 | FF-12 FF-17 FF-18 | V, 22 | INV-015 |
| AR-049 | MRS-INT-003 | AD-06 | ADR-024 | BC-03 | S8 S9 | FF-16 FF-20 FF-22 FF-23 | II, 8 | INV-007 |
| AR-050 | MRS-INT-010 | AD-16 | ADR-026 | BC-12 | S9 | FF-12 FF-17 FF-18 | V, 22 | INV-015 |
| AR-051 | MRS-MIS-001 | AD-07 | ADR-024 | BC-05 | S9 | FF-21 | V, 20 | INV-009 |
| AR-052 | MRS-MIS-002 | AD-02 | ADR-023 | BC-09 | S7 | FF-04 FF-08 | IV, 16 | INV-004 |
| AR-053 | MRS-MIS-003 | AD-07 | ADR-024 | BC-05 | S9 | FF-21 | V, 20 | INV-008 |
| AR-054 | MRS-MIS-004 | AD-07 | ADR-024 | BC-05 | S9 | FF-21 | V, 20 | INV-009 |
| AR-055 | MRS-OPS-010 | AD-14 | ADR-012 | Platform capability | S12 | FF-24 | VI, 27 | INV-006 |
| AR-056 | MRS-OPS-011 | AD-14 | ADR-012 | Platform capability | S12 | FF-24 | VI, 27 | INV-016 |
| AR-057 | MRS-OPS-012 | AD-14 | ADR-012 | Platform capability | S12 | FF-24 | III, 9 | INV-016 |
| AR-058 | MRS-OPS-013 | AD-14 | ADR-012 | Platform capability | S12 | FF-24 | III, 11 | INV-014 |
| AR-059 | MRS-OPS-014 | AD-14 | ADR-012 | Platform capability | S12 | FF-24 | IV, 17 | INV-006 |
| AR-060 | MRS-OPS-015 | AD-14 | ADR-012 | BC-14 | S12 | FF-24 | V, 25 | INV-016 |
| AR-061 | MRS-OPS-016 | AD-17 | ADR-012 | Platform capability | S11 S12 | FF-24 FF-25 | VI, 27 | INV-016 |
| AR-062 | MRS-OPS-020 | AD-17 | ADR-012 | Platform capability | S11 S12 | FF-24 FF-25 | I, 4 | INV-010 |
| AR-063 | MRS-OPS-021 | AD-17 | ADR-012 | Platform capability | S11 S12 | FF-24 FF-25 | VI, 27 | INV-001 |
| AR-064 | MRS-REL-001 | AD-06 | ADR-024 | BC-10 | S8 S9 | FF-16 FF-20 FF-22 FF-23 | VI, 27 | INV-006 |
| AR-065 | MRS-REL-010 | AD-11 | ADR-027 | Platform capability | S12 | FF-24 | VI, 27 | INV-016 |
| AR-066 | MRS-REL-011 | AD-11 | ADR-027 | Platform capability | S12 | FF-24 | VI, 27 | INV-016 |
| AR-067 | MRS-REL-012 | AD-06 | ADR-024 | BC-10 | S8 S9 | FF-16 FF-20 FF-22 FF-23 | IV, 17 | INV-006 |
| AR-068 | MRS-REL-013 | AD-12 | ADR-027 | Platform capability | S12 | FF-25 | VI, 27 | INV-006 |
| AR-069 | MRS-REL-014 | AD-06 | ADR-024 | BC-10 | S8 S9 | FF-16 FF-20 FF-22 FF-23 | IV, 17 | INV-007 |
| AR-070 | MRS-REL-015 | AD-12 | ADR-027 | Platform capability | S12 | FF-25 | VI, 27 | INV-012 |
| AR-071 | MRS-REL-016 | AD-06 | ADR-024 | BC-10 | S8 S9 | FF-16 FF-20 FF-22 FF-23 | IV, 17 | INV-006 |
| AR-072 | MRS-REL-017 | AD-11 | ADR-027 | Platform capability | S12 | FF-24 | VI, 27 | INV-016 |
| AR-073 | MRS-REL-018 | AD-12 | ADR-027 | Platform capability | S12 | FF-25 | VI, 27 | INV-011 |
| AR-074 | MRS-SEC-001 | AD-09 | ADR-028 | BC-02 | S12 | FF-08 FF-10 FF-11 FF-13 | II, 6 | INV-010 |
| AR-075 | MRS-SEC-002 | AD-09 | ADR-028 | BC-02 | S12 | FF-08 FF-10 FF-11 FF-13 | II, 6 | INV-002 |
| AR-076 | MRS-SEC-003 | AD-09 | ADR-028 | BC-09 | S12 | FF-08 FF-10 FF-11 FF-13 | II, 6 | INV-002 |
| AR-077 | MRS-SEC-004 | AD-09 | ADR-028 | BC-15 | S12 | FF-08 FF-10 FF-11 FF-13 | VI, 27 | INV-001 |
| AR-078 | MRS-SEC-010 | AD-09 | ADR-028 | Platform security | S12 | FF-08 FF-10 FF-11 FF-13 | II, 7 | INV-001 |
| AR-079 | MRS-SEC-011 | AD-09 | ADR-028 | BC-03 | S12 | FF-08 FF-10 FF-11 FF-13 | II, 8 | INV-002 |
| AR-080 | MRS-SEC-012 | AD-09 | ADR-028 | BC-02 | S12 | FF-08 FF-10 FF-11 FF-13 | II, 6 | INV-005 |
| AR-081 | MRS-SEC-013 | AD-02 | ADR-023 | BC-09 | S7 | FF-04 FF-08 | II, 6 | INV-002 |
| AR-082 | MRS-SEC-014 | AD-09 | ADR-028 | Platform security | S12 | FF-08 FF-10 FF-11 FF-13 | I, 4 | INV-015 |
| AR-083 | MRS-SEC-015 | AD-09 | ADR-028 | Platform security | S12 | FF-08 FF-10 FF-11 FF-13 | I, 4 | INV-015 |
| AR-084 | MRS-SEC-016 | AD-08 | ADR-025 | BC-13 | S10 | FF-26 | IV, 19 | INV-010 |
| AR-085 | MRS-SEC-017 | AD-09 | ADR-028 | BC-01 | S12 | FF-08 FF-10 FF-11 FF-13 | II, 8 | INV-016 |
| AR-086 | MRS-SEC-018 | AD-09 | ADR-028 | Platform security | S12 | FF-08 FF-10 FF-11 FF-13 | I, 4 | INV-015 |
| AR-087 | MRS-SEC-019 | AD-10 | ADR-009 | Platform security | S10 S12 | FF-10 | I, 4 | INV-001 |
| AR-088 | MRS-SEC-020 | AD-09 | ADR-028 | BC-02 | S12 | FF-08 FF-10 FF-11 FF-13 | II, 6 | INV-001 |
| AR-089 | MRS-SYS-001 | AD-05 | ADR-020 | BC-03 | S2 S4 | FF-05 FF-15 | III, 10 | INV-012 |
| AR-090 | MRS-SYS-002 | AD-17 | ADR-012 | BC-14 | S11 S12 | FF-24 FF-25 | V, 25 | INV-012 |
| AR-091 | MRS-SYS-003 | AD-15 | ADR-029 | BC-01 | S12 | FF-01 FF-02 FF-06 FF-19 | V, 23 | INV-002 |
| AR-092 | MRS-SYS-010 | AD-13 | ADR-001 | Platform capability | S12 | FF-22 | VI, 27 | INV-016 |
| AR-093 | MRS-SYS-011 | AD-15 | ADR-029 | All | S12 | FF-01 FF-02 FF-06 FF-19 | I, 2 | INV-003 |
| AR-094 | MRS-SYS-012 | AD-16 | ADR-026 | All | S9 | FF-12 FF-17 FF-18 | I, 2 | INV-012 |
| AR-095 | MRS-SYS-013 | AD-18 | ADR-001 | BC-01 | S5 S12 | FF-22 | VI, 28 | INV-012 |
| AR-096 | MRS-TEN-001 | AD-01 | ADR-003 | BC-02 | S12 | FF-07 FF-09 | II, 5 | INV-001 |
| AR-097 | MRS-TEN-002 | AD-15 | ADR-029 | BC-01 | S12 | FF-01 FF-02 FF-06 FF-19 | II, 5 | INV-019 |
| AR-098 | MRS-TEN-003 | AD-01 | ADR-003 | BC-01 | S12 | FF-07 FF-09 | II, 5 | INV-019 |
| AR-099 | MRS-TEN-010 | AD-01 | ADR-003 | Platform security | S12 | FF-07 FF-09 | II, 5 | INV-001 |
| AR-100 | MRS-TEN-011 | AD-10 | ADR-009 | BC-01 | S10 S12 | FF-10 | II, 5 | INV-019 |
| AR-101 | MRS-UX-001 | AD-07 | ADR-024 | BC-11 | S9 | FF-21 | V, 20 | INV-020 |
| AR-102 | MRS-UX-002 | AD-19 | ADR-018 | BC-05 | S1 S7 | FF-27 | V, 21 | INV-003 |
| AR-103 | MRS-UX-010 | AD-14 | ADR-012 | Experience plane | S12 | FF-24 | V, 21 | INV-016 |
| AR-104 | MRS-UX-011 | AD-19 | ADR-018 | Experience plane | S1 S7 | FF-27 | V, 21 | INV-004 |
| AR-105 | MRS-UX-012 | AD-19 | ADR-018 | Experience plane | S1 S7 | FF-27 | V, 21 | INV-008 |
| AR-106 | MRS-UX-013 | AD-19 | ADR-018 | Experience plane | S1 S7 | FF-27 | V, 21 | INV-020 |
| AR-107 | MRS-UX-014 | AD-19 | ADR-018 | Experience plane | S1 S7 | FF-27 | V, 21 | INV-003 |
| AR-108 | MRS-UX-015 | AD-19 | ADR-018 | Experience plane | S1 S7 | FF-27 | V, 21 | INV-020 |
| AR-109 | MRS-UX-016 | AD-19 | ADR-018 | Experience plane | S1 S7 | FF-27 | V, 21 | INV-020 |
| AR-110 | MRS-UX-017 | AD-19 | ADR-018 | Experience plane | S1 S7 | FF-27 | V, 21 | INV-001 |

## Invariant enforcement assignment

| Invariant | Fitness function or future enforcement |
|---|---|
| INV-001 | FF-07 FF-09 |
| INV-002 | FF-08 |
| INV-003 | FF-03 FF-04 |
| INV-004 | FF-20 |
| INV-005 | IV-16 approval tests |
| INV-006 | FF-20 |
| INV-007 | FF-16 FF-20 |
| INV-008 | IV-18 lost-response tests |
| INV-009 | FF-21 |
| INV-010 | IV-19 completeness check |
| INV-011 | FF-26 |
| INV-012 | FF-16 |
| INV-013 | III-9 false-merge set |
| INV-014 | III-11 isolation tests |
| INV-015 | FF-12 FF-14 |
| INV-016 | FF-22 |
| INV-017 | IV-15 policy tests |
| INV-018 | IV-16 dispatch tests |
| INV-019 | II-5 lifecycle tests |
| INV-020 | V-20 wording tests |
