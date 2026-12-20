# Phase 3 Security Requirements Traceability

| Field | Value |
|---|---|
| Document ID | P3-D39 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

Every attack tree has a row; nothing disappeared between modelling and reporting. Findings SEC-F01 to SEC-F14 map to gaps in deliverable 4 and risks in 37. Unresolved items are the rows marked NOT VERIFIED.

| Threat | Requirement | Control | Component | Evidence | Test | Result | Residual | Approval |
|---|---|---|---|---|---|---|---|---|
| AT-01 cross-tenant extraction | MRS-TEN-010, SEC-013 | RLS, catalogue checks | Database | reference_schema.sql | SV-02 | PASS on reference | SR-01, SR-02 | PROPOSED |
| AT-02 tenant spoofing | MRS-TEN-001, SEC-003 | Tenant from session | Access | Deliverable 14 | SV-01 | NOT VERIFIED | Low | PROPOSED |
| AT-03 privilege escalation | MRS-SEC-014, DEC-009 | Role rules, no self-grant | Access | Deliverable 20 | SV-01 | NOT VERIFIED | Medium | PROPOSED |
| AT-04 operator access | MRS-SEC-020, SEC-012 | Grants, MFA | Governance | Deliverable 21 | SV-06 | NOT VERIFIED | SR-03 | PROPOSED; risk accepted |
| AT-05 database bypass | MRS-TEN-010 | Roles, FORCE, checks | Database | run_rls_tests.py | SV-02 | PASS on reference | SR-02 | PROPOSED |
| AT-06 job substitution | MRS-TEN-001, EXE-002 | Envelope, per-task context | Worker | Deliverable 32 | SV-03 | NOT VERIFIED | Medium | PROPOSED |
| AT-07 AI leakage | MRS-AI-001, AI-005 | Context builder rules | Resolution | Deliverable 29 | SV-05 | NOT VERIFIED | Medium | PROPOSED |
| AT-08 retrieval poisoning | MRS-GOV-001, AI-001 | Sources, provenance | Knowledge | Deliverable 11 | SV-05 | NOT VERIFIED | SR-07 | PROPOSED |
| AT-09 AI tool execution | MRS-AI-005, AI-006 | No write path, contracts | Decision | Deliverable 29 | SV-05 | NOT VERIFIED | Low | PROPOSED |
| AT-10 credential theft | MRS-SEC-015 | Secret store | Integration | Deliverable 27 | SV-03 | NOT VERIFIED | Medium | PROPOSED |
| AT-11 webhook forgery | MRS-EXE-005, SEC-011 | Signature, replay | Intake | Deliverable 30 | SV-03 | NOT VERIFIED | Low | PROPOSED |
| AT-12 exfiltration | MRS-SEC-010, SEC-017 | Export permission, limits | Insight | Deliverable 28 | SV-01 | NOT VERIFIED | Medium | PROPOSED |
| AT-13 session compromise | MRS-SEC-002, SEC-012 | Session rules | Access | Deliverable 19 | SV-01 | NOT VERIFIED | Medium | PROPOSED |
| AT-14 supply chain | MRS-SEC-018 | Pinning, protection, scans | Pipeline | security.yml | SF-06 | NOT VERIFIED | SR-04, SR-11 | PROPOSED |
| AT-15 evidence tampering | MRS-EVD-002, SEC-016 | Append-only, anchor | Evidence | reference ledger tests | SV-02 | PASS on reference for update and delete; anchor NOT VERIFIED | Medium | PROPOSED |
| AT-16 workflow bypass | MRS-DEC-006, EXE-002 | Recheck at dispatch | Execution | Deliverable 32 | SV-04 | NOT VERIFIED | Low | PROPOSED |
| AT-17 suspension bypass | MRS-TEN-003 | State check at dispatch | Tenant | Deliverable 16 | SV-04 | NOT VERIFIED | Medium | PROPOSED |
| AT-18 cache leakage | MRS-TEN-010 | Tenant in key | Caches | Deliverable 13 | SV-01 | NOT VERIFIED | Low | PROPOSED |

## Findings to treatment

| Finding | Treatment decision | Where |
|---|---|---|
| F01, F02 | Mitigate: owner protects main, signs commits | SR-04 |
| F03 | Mitigate: scanner, ignore rules, CI (written) | SR-05 |
| F04 | Mitigate: SECURITY.md (written) | Done |
| F05 | Mitigate: owner action | SR-12 |
| F06 | Accept until pilot | SR-03 |
| F07 | Mitigate or accept, owner decides ADR-030 | SR-01 |
| F08-F10, F13 | Mitigate: catalogue checks (reference verified) | SR-02 |
| F11 | Mitigate: later phases | GAP-01 |
| F12 | Avoid: no real data | SR-06 |
| F14 | Mitigate: column grants proven on reference | Deliverable 15 |
