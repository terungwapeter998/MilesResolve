# Architecture Decision Records and Trade Studies

Deliverables 24 and 48. **No ADR is approved.** E-04 §14 approved a stack as a proposed baseline subject to requirements review. No pricing or load analysis has been done, so costs are qualitative or unpriced.

## Register

| ID | Decision | Status |
|---|---|---|
| ADR-001 | Modular monolith | PROPOSED |
| ADR-002 | Core language and services | PROPOSED |
| ADR-003 | Database and tenant isolation | PROPOSED |
| ADR-004 | Event delivery | PROPOSED |
| ADR-005 | Durable workflow technology | OPEN |
| ADR-006 | Vector retrieval | PROPOSED |
| ADR-007 | Policy representation | OPEN |
| ADR-008 | Cloud and infrastructure as code | PROPOSED |
| ADR-009 | Evidence immutability and erasure | OPEN |
| ADR-010 | Identity provider | OPEN |
| ADR-011 | API style | PROPOSED |
| ADR-012 | Observability | PROPOSED |
| ADR-013 | Frontend | PROPOSED |
| ADR-014 | Secrets and object storage | PROPOSED |
| ADR-015 | Containers and local development | PROPOSED |

## Records

### ADR-001 Modular monolith

- **Context:** Greenfield, capacity unknown, strong transactional invariants
- **Problem:** How to separate responsibilities without distributed failure modes
- **Constraints:** E-06 §4, §7, §8
- **Alternatives:** Modular monolith; microservices; unstructured monolith
- **Evaluation criteria:** Correctness, operability, cost, later extractability
- **Security and reliability:** One process is one blast radius; write credentials live only in the worker process
- **Decision:** Proposed: modular monolith, API and worker processes
- **Consequences:** Dependency rules must be enforced by tooling
- **Migration implications:** Extract along module contracts when scaling, isolation, ownership, release or reliability need is shown
- **Approval status:** Not approved

### ADR-002 Core language and services

- **Context:** E-03 lists NestJS and a Python intelligence service
- **Problem:** One language or two at the start
- **Constraints:** Team skills unknown; tenancy must be enforced once
- **Alternatives:** TypeScript only; TypeScript plus Python; Python only
- **Evaluation criteria:** Contract duplication, library fit, staffing
- **Security and reliability:** A second service duplicates tenancy enforcement
- **Decision:** Proposed: TypeScript with NestJS; add Python only on demonstrated need
- **Consequences:** ML tooling in TypeScript is thinner
- **Migration implications:** A Python service later consumes IF-04 and gets no write credentials
- **Approval status:** Not approved

### ADR-003 Database and tenant isolation

- **Context:** Multi-tenant transactional system
- **Problem:** How tenants are separated
- **Constraints:** E-06 §15, §21
- **Alternatives:** Shared tables with row-level security; schema per tenant; database per tenant
- **Evaluation criteria:** Isolation strength, migration cost, operations
- **Security and reliability:** Owners bypass RLS unless forced; superuser and BYPASSRLS always bypass; referential and unique checks are not filtered by RLS
- **Decision:** Proposed: PostgreSQL, shared tables, forced RLS, non-owner role, tenant_id in every key and foreign key
- **Consequences:** Every job and connection must set tenant context per transaction
- **Migration implications:** Tenant key on each row allows moving a tenant to its own database
- **Approval status:** Not approved

### ADR-004 Event delivery

- **Context:** State changes must produce events
- **Problem:** Dual writes lose events
- **Constraints:** No broker without demonstrated need
- **Alternatives:** Transactional outbox; direct publish; broker with change capture
- **Evaluation criteria:** Loss safety, operations, throughput
- **Security and reliability:** At-least-once delivery, idempotent consumers required
- **Decision:** Proposed: outbox and inbox in PostgreSQL
- **Consequences:** Polling load; ordering per aggregate only
- **Migration implications:** A broker can consume the outbox later without changing producers
- **Approval status:** Not approved

### ADR-005 Durable workflow technology

- **Context:** Approvals, waits, retries and reconciliation span days
- **Problem:** What keeps long-running state durable
- **Constraints:** Recovery must be testable; tenant confidentiality of payloads
- **Alternatives:** Temporal; PostgreSQL-backed state machine; cloud workflow service
- **Evaluation criteria:** Crash recovery, timers, versioning, cost, operations, exit
- **Security and reliability:** Workflow history may hold personal data; pass references
- **Decision:** Open: decide from a spike
- **Consequences:** Phase 17 design waits on the result
- **Migration implications:** Keep domain state in our tables so the engine can be replaced
- **Approval status:** Not approved

### ADR-006 Vector retrieval

- **Context:** Tenant-filtered semantic search
- **Problem:** Where embeddings live
- **Constraints:** No separate store without need; deletion must propagate
- **Alternatives:** pgvector; dedicated vector database; lexical search only
- **Evaluation criteria:** Filtered recall, latency, operations, deletion
- **Security and reliability:** Approximate indexes filter after scanning, so filtered recall can collapse; use exact search or iterative scans and test it
- **Decision:** Proposed: pgvector 0.8 or later, exact search first
- **Consequences:** Recall and latency must be measured per tenant size
- **Migration implications:** Embeddings are rebuildable from source documents
- **Approval status:** Not approved

### ADR-007 Policy representation

- **Context:** Refund and eligibility rules differ per tenant
- **Problem:** How policy is expressed and versioned
- **Constraints:** Deterministic, testable, safe for tenant authoring
- **Alternatives:** Typed rules as data; OPA; Cedar; code
- **Evaluation criteria:** Determinism, explanation, authoring safety, operations
- **Security and reliability:** Tenant-authored logic must not execute arbitrary code
- **Decision:** Open: compare by expressing refund rules in each
- **Consequences:** Phases 15 and 23 depend on it
- **Migration implications:** Versioned rules can be translated; decisions keep their original version
- **Approval status:** Not approved

### ADR-008 Cloud and infrastructure as code

- **Context:** A hosted environment is needed before a pilot
- **Problem:** Which provider and how it is provisioned
- **Constraints:** Managed database and keys; cost unknown
- **Alternatives:** AWS with Terraform; another major cloud; platform-as-a-service
- **Evaluation criteria:** Managed services, regions, cost, team familiarity
- **Security and reliability:** Shared responsibility; long-lived cloud keys prohibited in CI
- **Decision:** Proposed: AWS candidate, Terraform, containers
- **Consequences:** Operational skill needed
- **Migration implications:** Containers and standard PostgreSQL keep exit possible
- **Approval status:** Not approved

### ADR-009 Evidence immutability and erasure

> Decided on 2026-12-20: see `docs/phase-1/20-blocker-resolution.md`. The record below is the earlier open state.

- **Context:** Append-only ledger and privacy erasure requests
- **Problem:** Personal data trapped in immutable records
- **Constraints:** Jurisdiction duties unknown
- **Alternatives:** Personal data by reference; per-subject encryption with key destruction; redaction with re-chaining
- **Evaluation criteria:** Erasure completeness, integrity, complexity
- **Security and reliability:** Key loss destroys evidence content; key retention defeats erasure
- **Decision:** Open, leaning to references plus per-subject encryption
- **Consequences:** Must be settled before the Phase 7 schema
- **Migration implications:** Retrofitting means rewriting the ledger
- **Approval status:** Not approved

### ADR-010 Identity provider

- **Context:** Enterprise tenants need OIDC and SAML
- **Problem:** Build or buy authentication
- **Constraints:** No hand-built authentication
- **Alternatives:** Managed identity service; self-hosted open source; library in application
- **Evaluation criteria:** Federation, MFA, tenant model, cost, exit
- **Security and reliability:** Provider outage blocks sign-in
- **Decision:** Self-hosted Keycloak using OpenID Connect (authorization code with PKCE); SAML federation added later where an enterprise tenant requires it. Approved by the owner 2026-12-21 on the condition that the owner can operate it. Detail: docs/engineering/phase-6/04-adr-010-identity-provider.md
- **Consequences:** Phase 6 authentication proceeds behind the provider-neutral assertion interface
- **Migration implications:** Keep our own user IDs and map external subjects
- **Approval status:** Not approved

### ADR-011 API style

- **Context:** Web client and partners need contracts
- **Problem:** Which API style
- **Constraints:** Per-operation authorization must be clear
- **Alternatives:** REST with OpenAPI; GraphQL; gRPC
- **Evaluation criteria:** Authorization clarity, tooling, partner fit
- **Security and reliability:** Field-level authorization is harder in GraphQL
- **Decision:** Proposed: REST with OpenAPI
- **Consequences:** Some over-fetching
- **Migration implications:** Versioned paths allow parallel versions
- **Approval status:** Not approved

### ADR-012 Observability

- **Context:** Traces must cross API, worker and connectors
- **Problem:** Instrumentation standard
- **Constraints:** Vendor neutrality; no personal data in telemetry
- **Alternatives:** OpenTelemetry; vendor agent; logs only
- **Evaluation criteria:** Portability, coverage, cost
- **Security and reliability:** Telemetry can leak data; redaction tests required
- **Decision:** Proposed: OpenTelemetry
- **Consequences:** Backend still to be chosen
- **Migration implications:** Backend can change without re-instrumenting
- **Approval status:** Not approved

### ADR-013 Frontend

- **Context:** Agent workspace with real-time state
- **Problem:** Which web stack
- **Constraints:** Accessibility WCAG 2.2 AA; small team
- **Alternatives:** React with TypeScript and Vite; server-rendered framework; other SPA framework
- **Evaluation criteria:** Accessibility, team familiarity, maintenance
- **Security and reliability:** Client is untrusted; content security policy
- **Decision:** Proposed: React, TypeScript, Vite
- **Consequences:** Client-side rendering only
- **Migration implications:** API-first keeps the client replaceable
- **Approval status:** Not approved

### ADR-014 Secrets and object storage

- **Context:** Connector credentials and attachments
- **Problem:** Where secrets and files live
- **Constraints:** No secrets in database or repository
- **Alternatives:** Managed secret manager, KMS and object storage; self-hosted vault and storage
- **Evaluation criteria:** Rotation, access control, audit, cost
- **Security and reliability:** Per-tenant credential paths; signed short-lived file access
- **Decision:** Proposed: managed services of the ADR-008 cloud
- **Consequences:** Cloud coupling behind a port
- **Migration implications:** Secrets re-issued on move; objects copied
- **Approval status:** Not approved

### ADR-015 Containers and local development

- **Context:** Reproducible builds and local environment
- **Problem:** How artifacts are packaged
- **Constraints:** One-command setup
- **Alternatives:** Docker and Compose; buildpacks; bare processes
- **Evaluation criteria:** Reproducibility, familiarity
- **Security and reliability:** Pin base images by digest; non-root
- **Decision:** Proposed: Docker
- **Consequences:** Image maintenance
- **Migration implications:** Any OCI runtime can run the images
- **Approval status:** Not approved

## Trade-study register

Directive §12, all eleven fields per technology area.

### Core backend: TypeScript/NestJS (ADR-002)

- **Requirement:** SR-02, SR-07
- **Alternatives:** Fastify without framework; Python; JVM
- **Operational complexity:** Low to medium
- **Security:** Large dependency tree
- **Failure behavior:** Process restart; stateless API
- **Scaling:** Horizontal processes
- **Data consistency:** Database is authority
- **Cost:** Open source; staff cost unknown
- **Lock-in:** Framework kept out of domain
- **Migration and exit:** Domain code is plain TypeScript
- **Evidence:** Directive and E-04 candidate only

### Intelligence service: Python/FastAPI

- **Requirement:** SR-14, SR-20
- **Alternatives:** Stay in TypeScript
- **Operational complexity:** Adds a deployable and toolchain
- **Security:** Second tenancy enforcement point
- **Failure behavior:** Degrade to human handling
- **Scaling:** Scales separately
- **Data consistency:** No own authority data
- **Cost:** Extra hosting and upkeep
- **Lock-in:** Low
- **Migration and exit:** Delete behind IF-04
- **Evidence:** No demonstrated need: deferred

### Frontend: React/TypeScript (ADR-013)

- **Requirement:** SR-30, SR-31
- **Alternatives:** Server-rendered framework
- **Operational complexity:** Low
- **Security:** XSS through customer content
- **Failure behavior:** API outage shown clearly
- **Scaling:** Static assets
- **Data consistency:** Server state is authority
- **Cost:** Open source
- **Lock-in:** Component ecosystem
- **Migration and exit:** Rebuild against API
- **Evidence:** Candidate only

### Primary database: PostgreSQL (ADR-003)

- **Requirement:** SR-05, SR-09, SR-10
- **Alternatives:** MySQL; distributed SQL
- **Operational complexity:** Medium, managed
- **Security:** RLS caveats recorded in ADR-003
- **Failure behavior:** No dispatch when unavailable
- **Scaling:** Vertical, replicas, then tenant moves
- **Data consistency:** Serializable or locked where needed
- **Cost:** Managed instance; unpriced
- **Lock-in:** Low to medium
- **Migration and exit:** Standard dump and replication
- **Evidence:** PostgreSQL RLS documentation

### Vector retrieval: pgvector (ADR-006)

- **Requirement:** SR-15
- **Alternatives:** Dedicated vector store
- **Operational complexity:** Low, same database
- **Security:** Same RLS as data
- **Failure behavior:** Decline to answer
- **Scaling:** Partition or move at measured limit
- **Data consistency:** Same transaction as documents
- **Cost:** Included in database
- **Lock-in:** Low
- **Migration and exit:** Re-embed from source
- **Evidence:** pgvector filtering behaviour

### API contracts: REST/OpenAPI (ADR-011)

- **Requirement:** SR-42
- **Alternatives:** GraphQL; gRPC
- **Operational complexity:** Low
- **Security:** Per-route permission
- **Failure behavior:** Idempotency keys on writes
- **Scaling:** Stateless
- **Data consistency:** Explicit versioning
- **Cost:** Negligible
- **Lock-in:** Low
- **Migration and exit:** Parallel versions
- **Evidence:** Candidate only

### Orchestration: Temporal or alternative (ADR-005)

- **Requirement:** SR-24, SR-25
- **Alternatives:** PostgreSQL state machine; cloud workflow service
- **Operational complexity:** High if self-hosted
- **Security:** Payloads in history
- **Failure behavior:** Engine outage pauses work
- **Scaling:** Engine dependent
- **Data consistency:** Must not become a second business authority
- **Cost:** Managed pricing unverified
- **Lock-in:** Medium to high with Temporal
- **Migration and exit:** Domain state stays in our tables
- **Evidence:** None yet: spike required

### Model access: provider-neutral gateway

- **Requirement:** SR-16, SR-17
- **Alternatives:** Call one vendor SDK directly
- **Operational complexity:** Low to medium
- **Security:** Redaction and provider terms
- **Failure behavior:** Fallback then human
- **Scaling:** Provider rate limits
- **Data consistency:** No authority
- **Cost:** Usage-based; budgets required
- **Lock-in:** Prompts and behaviour differ by model
- **Migration and exit:** Re-evaluate on switch
- **Evidence:** Directive requirement

### Identity: OIDC/SAML (ADR-010)

- **Requirement:** SR-07, SR-08
- **Alternatives:** Managed; self-hosted; library
- **Operational complexity:** Low if managed
- **Security:** Central target
- **Failure behavior:** Sign-in fails closed
- **Scaling:** Provider handles
- **Data consistency:** Our database holds membership
- **Cost:** Per user or connection; unpriced
- **Lock-in:** Medium
- **Migration and exit:** Map external subjects
- **Evidence:** Standards requirement; no product chosen

### Containers: Docker (ADR-015)

- **Requirement:** SR-04
- **Alternatives:** Buildpacks
- **Operational complexity:** Low
- **Security:** Image vulnerabilities
- **Failure behavior:** Restart and health checks
- **Scaling:** More replicas
- **Data consistency:** Not applicable
- **Cost:** Negligible
- **Lock-in:** Low
- **Migration and exit:** OCI standard
- **Evidence:** Candidate only

### Infrastructure as code: Terraform (ADR-008)

- **Requirement:** SR-04, SR-38
- **Alternatives:** OpenTofu; cloud-native templates
- **Operational complexity:** Medium
- **Security:** State file holds sensitive values
- **Failure behavior:** Partial apply needs review
- **Scaling:** Modules
- **Data consistency:** State locking
- **Cost:** Tool licence terms to be checked
- **Lock-in:** Medium
- **Migration and exit:** OpenTofu is a near substitute
- **Evidence:** Candidate only

### Cloud: AWS (ADR-008)

- **Requirement:** SR-38, SR-41
- **Alternatives:** Azure; GCP; platform-as-a-service
- **Operational complexity:** Medium to high
- **Security:** IAM misconfiguration
- **Failure behavior:** Multi-zone first
- **Scaling:** Managed scaling
- **Data consistency:** Managed database
- **Cost:** Unpriced; volumes unknown
- **Lock-in:** Medium
- **Migration and exit:** Containers and PostgreSQL
- **Evidence:** Candidate only

### Observability: OpenTelemetry (ADR-012)

- **Requirement:** SR-37
- **Alternatives:** Vendor agents
- **Operational complexity:** Low to medium
- **Security:** Data leakage in telemetry
- **Failure behavior:** Loss of telemetry must not block requests
- **Scaling:** Sampling
- **Data consistency:** Not applicable
- **Cost:** Backend unpriced
- **Lock-in:** Low
- **Migration and exit:** Change exporter
- **Evidence:** Candidate only

### Secrets and KMS (ADR-014)

- **Requirement:** SR-27
- **Alternatives:** Self-hosted vault
- **Operational complexity:** Low if managed
- **Security:** Highest-value target
- **Failure behavior:** Fail closed on unavailability
- **Scaling:** Managed
- **Data consistency:** Rotation versioning
- **Cost:** Per secret and call; unpriced
- **Lock-in:** Medium
- **Migration and exit:** Re-issue credentials
- **Evidence:** Directive requirement

### Object storage (ADR-014)

- **Requirement:** SR-11, SR-36
- **Alternatives:** Database blobs
- **Operational complexity:** Low
- **Security:** Signed URLs, tenant prefixes
- **Failure behavior:** Retry upload; reject interaction if lost
- **Scaling:** Effectively unbounded
- **Data consistency:** Reference written after object
- **Cost:** Usage-based; unpriced
- **Lock-in:** Low
- **Migration and exit:** Copy objects
- **Evidence:** Candidate only

## Vendor facts checked on 2026-12-20

From web search results, not from reading the full pages. Re-verify against the pinned API version before design is final.

| Fact | Design effect | Source |
|---|---|---|
| Shopify `refundCreate` requires `@idempotent(key:)` from API version 2026-04; reuse of a key with different parameters is an error | Key is stored with the refund intent and reused on every retry | [refundCreate](https://shopify.dev/docs/api/admin-graphql/latest/mutations/refundCreate) |
| Webhooks carry an HMAC over the raw body; deduplicate on `X-Shopify-Webhook-Id` | Verify before parsing; tenant headers are not covered by the body HMAC (T-20) | [verify deliveries](https://shopify.dev/docs/apps/build/webhooks/verify-deliveries) |
| Failed deliveries are retried a limited number of times (official figure reported as eight in four hours) and the subscription can be removed | Poll for reconciliation and monitor subscriptions (T-19) | [troubleshooting](https://shopify.dev/docs/apps/build/webhooks/troubleshooting) |
| No ordering guarantee was found in official material | Treat order as unguaranteed | same |
| PostgreSQL owners bypass RLS unless forced; superusers and `BYPASSRLS` always bypass | ADR-003 role design | [row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) |
| pgvector filters after an approximate scan; iterative scans exist from 0.8.0 | ADR-006 | [0.8.0 release](https://www.postgresql.org/about/news/pgvector-080-released-2952/) |
| Nigeria Data Protection Act 2023 restricts cross-border transfers (ss. 41–43) and lists a right to erasure; duties and timelines not checked | ADR-009, Phase 26, hosting region | [NDPC GAID 2025](https://ndpc.gov.ng/wp-content/uploads/2025/07/NDP-ACT-GAID-2025-MARCH-20TH.pdf), [FPF summary](https://fpf.org/blog/nigerias-new-data-protection-act-explained/) |

## Still unknown before Phase 18

Independent read-back method and latency for each write; rate limits; whether read and write permissions can be held in separate Shopify credentials; development-store refund behaviour; helpdesk and payment provider idempotency.
