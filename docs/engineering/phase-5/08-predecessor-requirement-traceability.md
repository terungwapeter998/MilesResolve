# Predecessor Requirement Traceability

| Field | Value |
|---|---|
| Document ID | P5-D08 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Approval states come from the registers named; nothing here upgrades a proposal.

| Requirement | Source | Approval state | Implemented | Verified | Phase 5 treatment |
|---|---|---|---|---|---|
| Shared tables, forced RLS, non-owner role, tenant in every key (ADR-003) | Phase 2 17 | APPROVED | Reference schema only | 47 cases | Confirm; add registry (doc 02) |
| FK to tenant identity across schemas | Phase 2 10 rule 3 | APPROVED | No: no tenant table | No | Build the registry (T-F01) |
| Suspended or deprovisioned tenants lose access (INV-019) | Phase 1 | APPROVED | No | No | Enforce in the database (T-F02) |
| Signed tenant context (ADR-030) | Phase 3 44 | APPROVED 2026-12-20 | Library and migration 001 | 25 + 38 cases; E-2 to E-6 not run | Extend with tenant state |
| Tenant A cannot read, write or infer B on any existing path; forged id; reused pooled connection | Phase 0 Program II | APPROVED (programme text) | Database layer only | Database layer only, direct connections | Repeat per component as components appear |
| A CI check fails any tenant table without a policy | Phase 0 Program II | APPROVED (programme text) | Catalogue check on the reference schema | Yes (reference); not on a migrated product schema | Run on the migrated schema in CI (T-F07) |
| Region attribute; jurisdiction baseline NDPA | Phase 0 Program II; owner D-3 | APPROVED | No | No | Add `jurisdiction`, `data_region` to the registry |
| Retention defaults | Owner D-4 | APPROVED as defaults; legal review pending | No | No | Registry holds per-tenant overrides |
| Identity provider choice | ADR-010 | DEFERRED to Phase 6 | No | No | Membership behind an interface; Phase 6 may replace |
| Vector retrieval, object storage, containers, cloud | ADR-006, 014, 015, 008 | PROPOSED | No | No | Design rules only |
| Architecture fitness for module boundaries | ADR-029, Phase 4 | APPROVED | Checker with 0 modules | Fixtures | Register modules as they are created |
| Tests must use a role of the application's class | Phase 5 brief 4.10 | n/a | Yes | Yes | Keep |
| No arbitrary tenant-count ceiling | Phase 5 Law 14 | n/a (brief) | None in any tool | Search found 0 | Add a search to CI |
| Phase 4 recommendation: protect `main` and run CI before Phase 5 | Phase 4 45 | PROPOSED | No | `protected: false` observed earlier today | **Unmet; owner action** |
| Independent review of Phases 1 to 4 | Phase 3 Gate 18, Phase 4 Gate 22 | OPEN | No | No | Cannot be produced by this agent |
