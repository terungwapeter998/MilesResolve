# Quality Attribute Requirements

| Field | Value |
|---|---|
| Document ID | P1-D22 |
| Version | 1.1 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | As listed |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded; 1.1 (2026-12-20): AMD-001 applied |

Deliverable 22. Scenario form: stimulus and required response. Numeric targets are unresolved until workload data exists; the measurement is defined in the linked requirements.

| ID | Attribute | Stimulus | Response | Requirements |
|---|---|---|---|---|
| QA-SEC-1 | Security: confidentiality and integrity | Attacker alters or reads data in transit | Refused or unreadable | MRS-SEC-010, MRS-SEC-011 |
| QA-SEC-2 | Security: authentication and authorization | Unauthorized call to any route | Denied, recorded | MRS-SEC-002, MRS-SEC-003, MRS-SEC-012, MRS-SEC-013 |
| QA-SEC-3 | Security: tenant isolation | Forged tenant reference on any path | Zero disclosure | MRS-TEN-010 |
| QA-SEC-4 | Security: least privilege, secrets, integrations | Compromised connector process | Limited to declared operations | MRS-SEC-014, MRS-SEC-015, MRS-INT-010 |
| QA-SEC-5 | Security: auditability and abuse resistance | Actor floods or misuses a function | Limited and recorded | MRS-SEC-016, MRS-SEC-017 |
| QA-REL-1 | Reliability: availability, isolation, detection | A dependency fails | Others continue; alert raised | MRS-REL-010 to 012, MRS-REL-017 |
| QA-REL-2 | Reliability: recovery, retry, durability, workflow | Process or storage lost | No lost records, no repeated effect | MRS-REL-013 to 016, MRS-REL-018 |
| QA-PERF-1 | Performance: seven latency measures | Representative load | Percentiles measured; targets approved later | MRS-OPS-010 to 015, MRS-UX-010 |
| QA-SCAL-1 | Scalability | Growth in any listed dimension | Model predicts the first limit | MRS-SYS-010 |
| QA-MNT-1 | Maintainability: boundaries, ownership, API, schema, configuration, dependencies, docs, support | A change is made | Contained, reviewed, reversible | MRS-SYS-011, MRS-SYS-012, MRS-DAT-010, MRS-GOV-010 to 012, MRS-SEC-018, MRS-OPS-016 |
| QA-OBS-1 | Observability | An operator investigates a case | Full trace without sensitive data | MRS-OPS-020, MRS-OPS-021, MRS-SEC-019 |
| QA-UX-1 | Usability and accessibility | Agent or supervisor acts | Correct state understood; WCAG 2.2 AA | MRS-UX-011 to 017 |
| QA-PRV-1 | Privacy and governance | Data subject or auditor request | Minimized, retained, erased, residency and consent honoured | MRS-GOV-020 to 030 |
