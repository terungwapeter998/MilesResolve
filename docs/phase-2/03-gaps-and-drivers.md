# Architecture Gap Register and Driver Register

| Field | Value |
|---|---|
| Document ID | P2-D06, D07 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | See 17-adrs.md |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverables 6 and 7.

## 1. Gaps and defects (6)

Findings F2-01 to F2-12 are in `02-repository-investigation.md`. Design gaps still open:

| ID | Gap | Severity | Needed by |
|---|---|---|---|
| G-01 | No method to verify customer identity per channel | Critical | Phase 9 |
| G-02 | Provider read-back, idempotency and permission separation unverified | Critical | Spike before Phase 18 |
| G-03 | No performance, availability or recovery targets | High | Phase 27 |
| G-04 | No named module owners or reviewers | High | Program I exit |
| G-05 | Policy representation and workflow engine undecided | High | Phases 15 and 17 |
| G-06 | Jurisdictions unknown | High | Real customer data |
| G-07 | Field-level contracts and schemas not designed | Expected | Each phase |
| G-08 | Closed by AMD-002 (scenarios SC-21 to SC-26) | Medium | Done |

## 2. Architectural drivers (7)

| ID | Driver | Requirements | Constraint | ADR |
|---|---|---|---|---|
| AD-01 | Tenant isolation | MRS-TEN-001, MRS-TEN-003, MRS-TEN-010 | Server-derived tenant only | ADR-003 |
| AD-02 | Deterministic business authority | MRS-MIS-002, MRS-DEC-001, MRS-DEC-002, MRS-DEC-003, MRS-DEC-004, MRS-DEC-005, MRS-DEC-006, MRS-DEC-007, MRS-DEC-008, MRS-DEC-009, MRS-SEC-013 | No model code in the decision path | ADR-023 |
| AD-03 | AI containment | MRS-AI-002, MRS-AI-003, MRS-AI-004, MRS-AI-005, MRS-AI-006, MRS-AI-007, MRS-AI-008 | No path from intelligence to execution | ADR-022 |
| AD-04 | Customer identity integrity | MRS-DAT-001, MRS-DAT-002 | No probabilistic merge | ADR-020 |
| AD-05 | Data ownership | MRS-DAT-003, MRS-DAT-010, MRS-SYS-001, MRS-GOV-001, MRS-AI-001 | One owner per fact | ADR-020 |
| AD-06 | Durable execution | MRS-EXE-001, MRS-EXE-002, MRS-EXE-005, MRS-INT-001, MRS-INT-003, MRS-REL-001, MRS-REL-012, MRS-REL-014, MRS-REL-016 | At-least-once delivery | ADR-024 |
| AD-07 | External outcome verification | MRS-EXE-003, MRS-EXE-004, MRS-MIS-001, MRS-MIS-003, MRS-MIS-004, MRS-UX-001 | Acknowledgement is not completion | ADR-024 |
| AD-08 | Evidence integrity | MRS-EVD-001, MRS-EVD-002, MRS-EVD-003, MRS-EVD-004, MRS-SEC-016, MRS-GOV-029, MRS-GOV-030 | Atomic with state | ADR-025 |
| AD-09 | Security | MRS-SEC-001, MRS-SEC-002, MRS-SEC-003, MRS-SEC-004, MRS-SEC-010, MRS-SEC-011, MRS-SEC-012, MRS-SEC-014, MRS-SEC-015, MRS-SEC-017, MRS-SEC-018, MRS-SEC-020 | Deny by default | ADR-028 |
| AD-10 | Privacy | MRS-SEC-019, MRS-GOV-020, MRS-GOV-021, MRS-GOV-022, MRS-GOV-023, MRS-GOV-024, MRS-GOV-025, MRS-GOV-026, MRS-GOV-027, MRS-GOV-028, MRS-TEN-011 | Jurisdictions unknown | ADR-009 |
| AD-11 | Availability | MRS-REL-010, MRS-REL-011, MRS-REL-017 | Single region | ADR-027 |
| AD-12 | Recoverability | MRS-REL-013, MRS-REL-015, MRS-REL-018 | Objectives not yet set | ADR-027 |
| AD-13 | Scalability | MRS-SYS-010 | Load unknown | ADR-001 |
| AD-14 | Performance | MRS-OPS-010, MRS-OPS-011, MRS-OPS-012, MRS-OPS-013, MRS-OPS-014, MRS-OPS-015, MRS-UX-010 | No targets without baselines | ADR-012 |
| AD-15 | Maintainability | MRS-SYS-003, MRS-SYS-011, MRS-GOV-002, MRS-GOV-010, MRS-GOV-011, MRS-GOV-012, MRS-TEN-002 | Small team | ADR-029 |
| AD-16 | Integration extensibility | MRS-INT-002, MRS-INT-010, MRS-SYS-012 | No provider approved | ADR-026 |
| AD-17 | Operational observability | MRS-OPS-016, MRS-OPS-020, MRS-OPS-021, MRS-SYS-002 | Telemetry holds no secrets | ADR-012 |
| AD-18 | Cost governance | MRS-SYS-013 | No pricing yet | ADR-001 |
| AD-19 | Human operational usability | MRS-UX-002, MRS-UX-011, MRS-UX-012, MRS-UX-013, MRS-UX-014, MRS-UX-015, MRS-UX-016, MRS-UX-017 | People handle the limits of automation | ADR-018 |

**Greatest influence on the design:** AD-02 and AD-03 (the authority chain shapes module dependencies), AD-01 (every table and message), AD-06 and AD-07 (the attempt state machine and worker), AD-08 (atomic evidence, which is why there is one database). Driver order reflects these invariants and risks, not preference.
