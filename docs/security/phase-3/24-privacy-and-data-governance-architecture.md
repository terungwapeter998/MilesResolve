# Privacy and Data Governance Architecture

| Field | Value |
|---|---|
| Document ID | P3-D24 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

**No compliance is claimed.** Owner baseline (46 D-3, 2026-12-20): Nigeria, NDPA 2023, is the primary initial jurisdiction; GDPR and others are later targets. The tenant record must carry `jurisdiction` and `data_region`. This is an engineering baseline, not a legal finding; applicability and transfer rules still need qualified legal review (OD-09 partly resolved).

## Privacy impact assessment

| Item | Assessment |
|---|---|
| Purpose | Resolve a tenant's customer requests |
| Roles | Tenant expected controller, platform expected processor: **legal review required** |
| Data and subjects | Deliverable 23; tenant staff and customers, possibly children: unknown |
| Systems | Platform, model provider, commerce and payment systems |
| Third-party processors | None selected |
| Cross-border transfers | Unknown; model provider likely abroad: **legal review required** |
| Retention | No periods approved; required before real data (MRS-GOV-023) |
| Controls | Isolation, minimization, redaction, access grants, erasure design |
| Residual risks | Free text holds unexpected sensitive data; erasure from provider and backups |
| Unresolved legal questions | Lawful basis, consent, breach notice periods, residency, erasure by key destruction |

## Rights handling (§9.4)

Access, correction, export, deletion, restriction, consent and legal hold are tenant-initiated operations with identity check, record and due date. Whether each right applies depends on category and jurisdiction: **legal review required**.
