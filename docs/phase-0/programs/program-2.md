# Program II — Core Platform, Identity and Data Integrity (Phases 5–8)

Status: PROPOSED. Not authorized.

## Charter

| Element | Content |
|---------|---------|
| Mission and scope | Secure, authoritative foundation: tenancy, identity, canonical data, ingestion |
| Exclusions | AI features, external writes, end-user product UI |
| Requirements | SR-05–SR-12 |
| Architecture | tenancy, identity, interaction modules; PostgreSQL with RLS; outbox |
| Prerequisites | Program I exit; ADR-003, 004, 009, 010 |
| Work packages | The four phases below |
| Data and authority | Tenant, user, role, core entities, raw interactions, events |
| Security and privacy | Isolation, authentication, least privilege, classification before schema |
| Reliability and failure | At-least-once events, idempotent consumers, dead-letter and replay |
| Implementation | Tenancy first; every later table inherits its policy and tests |
| Verification | Two-tenant adversarial suite, constraint, concurrency, replay tests |
| Artifacts | tenant, identity, data and event architectures; test strategies; per phase in [work-items.md](work-items.md) |
| Unresolved decisions | ADR-003, 004, 009, 010; jurisdictions (OD-09) |
| Exit gates | Program II row and IG-1, `06` §4 |
| Risks | RLS bypass through pooling or owner roles; schema churn |
| Change control | `11` §2 |

## Phase 5 — Multi-Tenant Isolation and Lifecycle
- **Scope:** tenant identity, provisioning, suspension, deprovisioning, configuration, isolation in API, database, workers, events, caches, retrieval, analytics, exports; quotas; region attribute.
- **Depends:** 4. **Work:** WP5.1 tenant context and RLS; WP5.2 lifecycle; WP5.3 isolation test kit every module must pass.
- **Outputs:** tenant architecture, lifecycle and data model, isolation policy, test strategy.
- **Accept when:** tenant A cannot read, write or infer B through any existing path, including with a forged tenant ID and a reused pooled connection; a CI check fails any tenant table without a policy.

## Phase 6 — Identity, Authentication, Authorization, Privileged Access
- **Scope:** user and workload identity, authentication, RBAC with attributes where justified, sessions, revocation, privileged and emergency access, authorization audit.
- **Depends:** 5, ADR-010. **Work:** WP6.1 federation; WP6.2 permission matrix as code; WP6.3 break-glass.
- **Outputs:** identity architecture, authorization model, permission matrix, privileged-access policy, verification plan.
- **Accept when:** every route declares a permission (deny by default, checked in CI); matrix tests pass for allow and deny; revocation takes effect within a stated bound.

## Phase 7 — Canonical Data, Domain Integrity, Transactions
- **Scope:** entities, ownership, lifecycles, constraints, transactions, concurrency, money and time, validation, migrations, lineage, append-only audit primitive, minimal case model.
- **Depends:** 5, ADR-009, data classification. **Work:** WP7.1 model; WP7.2 migrations; WP7.3 audit primitive.
- **Outputs:** data model, database architecture, lifecycle specifications, transaction map, integrity requirements.
- **Accept when:** constraints reject invalid states in direct SQL tests; concurrent updates cannot lose writes; money is integer minor units with currency; migrations run forward on seeded data with a tested recovery path.

## Phase 8 — Event Messaging and Interaction Ingestion
- **Scope:** ingestion contracts, event schemas and versions, idempotency, outbox/inbox, retry, dead-letter, ordering, replay, provenance, tenant-aware processing.
- **Depends:** 7, ADR-004. **Work:** WP8.1 envelope and outbox; WP8.2 first intake (one webhook source, one email path); WP8.3 replay tooling.
- **Outputs:** event architecture, ingestion specification, event catalog, schema governance, messaging test plan.
- **Accept when:** duplicate and reordered deliveries produce one effect; a crash between commit and publish loses nothing; forged and replayed webhooks are rejected.

Work items with acceptance evidence for each phase: [work-items.md](work-items.md).
