# Security Gap Register

| Field | Value |
|---|---|
| Document ID | P3-D04 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

Each gap has one treatment and an owning later phase or program. "Owner" means a decision or action only the Project Owner can take.

| Gap | Description | Findings | Blocks | Treatment | Where |
|---|---|---|---|---|---|
| GAP-01 | No identity, session or authorization implementation | F11 | Any user feature | Mitigate | Program II Phase 6 |
| GAP-02 | No tenant data layer | F07-F10, F13 | Any tenant data | Mitigate | Program II Phases 7-8 |
| GAP-03 | Tenant context is forgeable by the application role | F07 | Real customer data | Mitigate: ADR-030 APPROVED 2026-12-20 (46); open until implemented and E-1 to E-6 pass | Program II Phase 7 |
| GAP-04 | Repository protections unverified | F01, F02 | Trust in the record | Mitigate | Owner now |
| GAP-05 | CI gates never executed | F03 | Regression control | Mitigate | After push |
| GAP-06 | Single administrator | F06 | Real money | Accept until pilot, then mitigate | Owner |
| GAP-07 | Jurisdictions unknown | F12 | Real personal data | Avoid: collect none. Baseline set: Nigeria, NDPA 2023 (46 D-3); legal review pending | Owner and counsel |
| GAP-08 | No key management or secret store chosen | F11 | Any credential | Mitigate: custody standard decided (46 D-2); store product and implementation open | Before first integration |
| GAP-09 | No monitoring or incident capability | F11 | Production | Mitigate | Program II and release phases |
| GAP-10 | No independent review | All | Gates 1.11, 2.14, 3.18 | Mitigate | Owner and team |

Finding IDs are SEC-F-numbers from deliverable 1.
