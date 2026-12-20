# Architecture Decision Records and Trade Studies

Deliverables 24 and 48. **No ADR is approved.** E-04 §14 approved a stack as a *proposed baseline* subject to requirements-based review; that review is what these records hold. Cost figures are not given: no load or pricing analysis has been done.

## ADR register

| ID | Decision | Status | Decide by |
|----|----------|--------|-----------|
| ADR-001 | Modular monolith, hexagonal modules | PROPOSED | Phase 2 |
| ADR-002 | TypeScript/NestJS core; no separate Python service at first | PROPOSED | Phase 2 |
| ADR-003 | PostgreSQL, shared schema set, row-level security | PROPOSED | Phase 5 |
| ADR-004 | Transactional outbox in PostgreSQL; no broker initially | PROPOSED | Phase 8 |
| ADR-005 | Durable workflow technology | OPEN | Phase 17 (spike earlier) |
| ADR-006 | pgvector for retrieval | PROPOSED | Phase 11 |
| ADR-007 | Policy representation: typed rules as data vs policy engine (OPA, Cedar) | OPEN | Phase 15 |
| ADR-008 | Cloud and infrastructure as code (AWS, Terraform) | PROPOSED | Phase 4 |
| ADR-009 | Evidence immutability versus erasure: personal data by reference, crypto-shredding | OPEN | Phase 7 |
| ADR-010 | Identity provider: managed OIDC/SAML service vs self-hosted | OPEN | Phase 6 |
| ADR-011 | REST with OpenAPI | PROPOSED | Phase 4 |
| ADR-012 | OpenTelemetry instrumentation | PROPOSED | Phase 4 |

## Records

Each record: context and problem; constraints; alternatives and criteria; security, reliability and migration implications; decision and consequences; approval.

### ADR-001 Modular monolith
- **Context:** greenfield, team capacity unknown, strong transactional invariants. **Constraints:** E-06 §4, §7, §8.
- **Alternatives:** microservices (network failure modes, distributed transactions, operational load); unstructured monolith (erodes boundaries).
- **Criteria:** correctness, operability, cost, later extractability.
- **Implications:** one deployable is one blast radius, so intelligence-to-execution separation is enforced by dependency tests and database roles. Extraction later follows module contracts.
- **Extraction triggers:** demonstrated scaling, isolation, team ownership, release independence or reliability need.
- **Approval:** pending.

### ADR-002 Language and services
- **Context:** E-03 lists NestJS and Python/FastAPI. Models are reached over HTTP, so orchestration needs no Python.
- **Alternatives:** two languages from the start (duplicated contracts and tenancy enforcement); Python core.
- **Implications:** one place to enforce tenancy. A Python service may be added for evaluation or ML work when a need is shown; it gets no write credentials.
- **Lock-in/exit:** framework kept out of domain code. **Approval:** pending.

### ADR-003 Data store and tenant isolation
- **Alternatives:** database per tenant (strong isolation, heavy operations); schema per tenant (migration fan-out); shared tables with RLS.
- **Security:** RLS needs care: tenant set per transaction so pooled connections cannot leak it; `FORCE ROW LEVEL SECURITY`; application role is not owner and lacks `BYPASSRLS`; workers set context per job; views and definer functions reviewed.
- **Scale/exit:** tenant key on every row allows later dedicated databases. **Approval:** pending.

### ADR-004 Outbox
- **Problem:** state change and event must not diverge. **Alternatives:** dual write (loses events); broker (more infrastructure).
- **Implications:** at-least-once delivery, idempotent consumers, ordering per aggregate only. Move to a broker when measured load requires it. **Approval:** pending.

### ADR-005 Workflow technology (open)
- **Candidates:** Temporal (managed or self-hosted); PostgreSQL-backed state machine; cloud workflow service.
- **Criteria:** crash recovery, timers, versioning, tenant isolation, payload confidentiality, cost, operability, exit.
- **Evidence required:** spike running the refund flow with crash, duplicate and lost-response injection on the two leading candidates.

### ADR-006 pgvector
- **Alternatives:** dedicated vector database (second store to isolate and delete from). **Trigger to revisit:** measured recall or latency below target at real corpus size. **Approval:** pending.

### ADR-007 Policy representation (open)
- **Criteria:** determinism, testability, tenant authoring safety (Phase 23), explanation, versioning. **Evidence required:** express refund eligibility and limits in each and compare.

### ADR-008 Cloud
- **Alternatives:** other major clouds; platform-as-a-service for the pilot. **Criteria:** managed PostgreSQL and KMS, region coverage for target tenants, cost, team familiarity (UNKNOWN). **Exit:** containers and standard PostgreSQL. **Approval:** pending.

### ADR-009 Evidence and erasure (open)
- **Problem:** append-only records must not trap personal data. **Direction:** ledger stores identifiers and hashes; personal data lives in erasable stores, or is encrypted per data subject with destroyable keys. **Needs:** legal input on retention duties.

### ADR-010 Identity (open)
- **Criteria:** SAML and OIDC federation, tenant model, MFA, token revocation, cost, exit. Authentication is bought or uses a maintained library; it is not hand-built.

### ADR-011 REST/OpenAPI
- **Alternatives:** GraphQL (harder per-field authorization), gRPC (poor browser and partner fit). **Approval:** pending.

### ADR-012 OpenTelemetry
- **Reason:** vendor-neutral. **Security:** no personal data or secrets in spans or logs. **Approval:** pending.

## Technology candidates not yet studied

React/TypeScript/Vite (frontend, study Phase 21); Docker (Phase 4); managed secrets, KMS and object storage (Phase 4); analytics warehouse (only when PostgreSQL is measurably insufficient).

## Facts that must be verified before Phase 18

UNKNOWN today, and they shape the execution design: whether each Shopify, helpdesk and payment write operation accepts an idempotency key; how each outcome can be read back independently; rate limits; webhook signing and redelivery behaviour; development-store support for refund testing.
