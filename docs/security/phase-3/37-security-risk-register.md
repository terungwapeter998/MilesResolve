# Security Risk Register

| Field | Value |
|---|---|
| Document ID | P3-D37 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

Likelihood and impact 1 to 4; severity from the product using the method in deliverable 1. Treatment is one of mitigate, avoid, transfer, accept. **The only recorded acceptance is SR-03**, in docs/phase-2/25-risk-acceptance.md. SR-01 is not accepted. Nothing is hidden: SR-02 is Critical in design and is treated by checks that exist only on the reference schema.

| ID | System | Scenario | Likelihood | Impact | Severity | Controls | Treatment | Residual | Owner | Approver | Review |
|---|---|---|---|---|---|---|---|---|---|---|---|
| SR-01 | Database | Injected SQL chooses tenant (F07) | 2 | 4 | High | Parameterization | Mitigate (ADR-030 approved 2026-12-20; implementation and E-1 to E-6 pending) | Open | Project Owner | Project Owner | Before real data |
| SR-02 | Database | Bypass object added (F08-F10) | 3 | 4 | Critical | SF-01 to SF-04 | Mitigate | Low once running on product | Project Owner | Project Owner | Phase 7 |
| SR-03 | Operations | Single administrator (F06) | 2 | 4 | High | Owner acceptance | Accept until pilot | High | Project Owner | Project Owner | Before pilot (accepted 2026-12-20) |
| SR-04 | Repository | Unprotected or unsigned main (F01, F02) | 2 | 3 | High | None verified | Mitigate | Open | Project Owner | Project Owner | Now |
| SR-05 | Repository | Secret committed (F03) | 2 | 3 | High | Scanner, ignore, CI (unrun) | Mitigate | Medium | Project Owner | Project Owner | After first CI run |
| SR-06 | Privacy | Real personal data before jurisdictions known (F12) | 2 | 4 | High | Rule: no real data (still in force; baseline NDPA 2023 and retention defaults set in 46, legal review pending) | Avoid | Low while rule holds | Project Owner | Project Owner | Before pilot |
| SR-07 | AI | Injection biases an approver | 3 | 3 | High | Source facts shown | Mitigate | Medium | Project Owner | Project Owner | Phase 12 |
| SR-08 | Execution | Duplicate or lost money movement | 2 | 4 | High | dispatching state, one open intent | Mitigate | Medium | Project Owner | Project Owner | Provider spike |
| SR-09 | Platform | Capacity claim without test | 2 | 2 | Low | No claim made | Avoid | Low | Project Owner | Project Owner | Phase 3 exit |
| SR-10 | Governance | No independent review | 3 | 3 | High | Owner and team to review | Mitigate | Open | Project Owner | Project Owner | Before Program I exit |
| SR-11 | Supply chain | Compromised dependency or tooling | 2 | 4 | High | Pinned actions | Mitigate | Open | Project Owner | Project Owner | First dependency |
| SR-12 | Developer machine | Database exposed on all interfaces (F05) | 2 | 2 | Low | None | Mitigate | Open | Project Owner | Project Owner | Now |
