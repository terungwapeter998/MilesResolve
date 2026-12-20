# System Threat Model

| Field | Value |
|---|---|
| Document ID | P3-D06 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

## Assets, in order of harm

1. Customer personal data and conversations. 2. Authority to move money or change orders. 3. Tenant integration credentials. 4. Evidence ledger. 5. Source, pipeline and secrets. 6. Availability.

## Actors

Anonymous attacker; tenant user; malicious tenant administrator; compromised account; platform operator; compromised integration or external system; model provider; content author; compromised workload.

## Method

STRIDE per trust boundary (08) for coverage, attack trees (09) for the paths that lose assets 1 to 3, abuse cases (10) for legitimate features used wrongly. Phase 0 T-01 to T-20 and Phase 2 TH-01 to TH-19 remain valid; this phase adds the database bypass paths, dispatcher scope and repository boundary. **The platform is unbuilt: threats are against the approved design, and "existing control" means designed unless deliverable 2 says it exists.**

## Highest risks

Cross-tenant disclosure through the database layer or a background path; duplicate or unauthorized money movement; infrastructure administrator override; injected content steering an approver.
