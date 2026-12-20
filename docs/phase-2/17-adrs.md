# Architecture Decision Record Register

| Field | Value |
|---|---|
| Document ID | P2-D41 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | All |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 41; directive §21. **The twenty records below are APPROVED** ([record](24-approval-record.md)); ADRs under "Other ADRs" keep their own state. Numbers already used in Phase 0 keep their meaning; the records below are the Phase 2 versions. Statuses: PROPOSED, UNDER_REVIEW, APPROVED, REJECTED, DEFERRED, SUPERSEDED. Driver IDs are in `03-gaps-and-drivers.md`.

## Register

| ADR | Required topic | Status |
|---|---|---|
| ADR-001 | Overall architectural style | APPROVED |
| ADR-016 | Domain decomposition | APPROVED |
| ADR-017 | Process and deployment units | APPROVED |
| ADR-018 | Seven logical planes | APPROVED |
| ADR-019 | Subsystem and module boundaries | APPROVED |
| ADR-020 | Data ownership | APPROVED |
| ADR-021 | Communication patterns | APPROVED |
| ADR-004 | Event architecture | APPROVED |
| ADR-011 | API and contract strategy | APPROVED |
| ADR-003 | Tenant isolation | APPROVED |
| ADR-022 | AI architecture boundaries | APPROVED |
| ADR-023 | Decision and authorization boundaries | APPROVED |
| ADR-005 | Workflow orchestration | APPROVED |
| ADR-024 | Execution architecture | APPROVED |
| ADR-025 | Evidence architecture | APPROVED |
| ADR-026 | Integration architecture | APPROVED |
| ADR-027 | Deployment topology | APPROVED |
| ADR-028 | Security boundaries | APPROVED |
| ADR-012 | Observability architecture | APPROVED |
| ADR-029 | Architectural fitness enforcement | APPROVED |

## Other ADRs

| ADR | Title | State (records in docs/phase-0/05-decisions.md) |
|---|---|---|
| ADR-002 | Core language | PROPOSED |
| ADR-006 | Vector retrieval | PROPOSED |
| ADR-007 | Policy representation | DEFERRED to a comparison before Phase 15 |
| ADR-008 | Cloud and infrastructure as code | PROPOSED |
| ADR-009 | Evidence and erasure | Decided under owner delegation (docs/phase-1/20-blocker-resolution.md) |
| ADR-010 | Identity provider | DEFERRED to Phase 6 |
| ADR-013 | Frontend | PROPOSED |
| ADR-014 | Secrets and object storage | PROPOSED |
| ADR-015 | Containers | PROPOSED |

## Records

### ADR-001 Overall architectural style

- **Status:** APPROVED
- **Context:** Greenfield, no code, unknown load
- **Problem:** How to structure the system
- **Architectural drivers:** AD-02, AD-06, AD-15
- **Constraints:** One small team
- **Options considered:** Modular monolith; distributed modular; microservices; hybrid
- **Evaluation criteria:** 18-trade-study
- **Trade-off analysis:** Atomicity and low operations against weaker fault isolation
- **Decision:** Modular monolith with API and worker processes
- **Rationale:** Scores highest in every weighting tried, on judgement-based scores
- **Consequences:** Boundaries rely on tooling
- **Security implications:** One server image; one trust zone per process
- **Reliability implications:** Shared failure domain
- **Data implications:** Local transactions available
- **Operational implications:** Simplest to run
- **Migration implications:** Extraction along module contracts
- **Verification requirements:** Dependency checks
- **Approval authority:** Project Owner
- **Supersession:** Restates Phase 0 ADR-001

### ADR-016 Domain decomposition

- **Status:** APPROVED
- **Context:** 22 candidate domains
- **Problem:** Where boundaries lie
- **Architectural drivers:** AD-05, AD-15
- **Constraints:** No code to derive from
- **Options considered:** 22 contexts; 10 as in Phase 0; 15
- **Evaluation criteria:** Authority, language, consistency
- **Trade-off analysis:** Fewer contexts blur authority; more create chatter
- **Decision:** Fifteen contexts
- **Rationale:** Each has distinct authority or lifecycle
- **Consequences:** Policy and authorization share one context
- **Security implications:** Clear owners
- **Reliability implications:** Fewer cross-context failures
- **Data implications:** One owner per fact
- **Operational implications:** Fifteen schemas
- **Migration implications:** Split a context by moving its module and schema
- **Verification requirements:** Ownership review
- **Approval authority:** Project Owner
- **Supersession:** Revises Phase 0 context map

### ADR-017 Process and deployment units

- **Status:** APPROVED
- **Context:** Writes are the riskiest operation
- **Problem:** What runs where
- **Architectural drivers:** AD-09, AD-11
- **Constraints:** No broker or orchestrator required
- **Options considered:** One process; API and worker; a service per subsystem
- **Evaluation criteria:** Credential isolation, cost, failure
- **Trade-off analysis:** Two processes add little cost and isolate write credentials
- **Decision:** API, worker, dispatcher and scheduled jobs from one image
- **Rationale:** Least privilege without distributed calls
- **Consequences:** Roles and secrets per process
- **Security implications:** Gateway code present but inert in API
- **Reliability implications:** Workers fail independently
- **Data implications:** None
- **Operational implications:** Two scaling groups
- **Migration implications:** A process can become a service later
- **Verification requirements:** Deployment test that API cannot load write credentials
- **Approval authority:** Project Owner
- **Supersession:** New

### ADR-018 Seven logical planes

- **Status:** APPROVED
- **Context:** Phase 0 planes
- **Problem:** Are planes layers or groupings
- **Architectural drivers:** AD-15
- **Constraints:** Feedback flows upward
- **Options considered:** Strict layers; groupings with module rules
- **Evaluation criteria:** Enforceability
- **Trade-off analysis:** Strict layering would forbid outcome feedback
- **Decision:** Planes are groupings; module dependency rules enforce
- **Rationale:** Rules can be checked, diagrams cannot
- **Consequences:** Two vocabularies to keep aligned
- **Security implications:** None direct
- **Reliability implications:** None
- **Data implications:** None
- **Operational implications:** None
- **Migration implications:** Planes can be redrawn without code change
- **Verification requirements:** Module rules
- **Approval authority:** Project Owner
- **Supersession:** Refines Phase 0 planes

### ADR-019 Subsystem and module boundaries

- **Status:** APPROVED
- **Context:** Twelve subsystems omit case management
- **Problem:** How subsystems map to code
- **Architectural drivers:** AD-15
- **Constraints:** Keep S1 to S12 identifiers
- **Options considered:** Twelve modules; fifteen context modules
- **Evaluation criteria:** Ownership clarity
- **Trade-off analysis:** Subsystem numbering stays for traceability, code follows contexts
- **Decision:** Sixteen modules including kernel; subsystems are views over them
- **Rationale:** Case is core and needs an owner
- **Consequences:** Code layout and subsystem list differ
- **Security implications:** Fewer accidental paths
- **Reliability implications:** None
- **Data implications:** Schema per context
- **Operational implications:** Module ownership needed
- **Migration implications:** Renaming is cheap before code
- **Verification requirements:** Cycle and rule checks
- **Approval authority:** Project Owner
- **Supersession:** Refines Phase 0 subsystems

### ADR-020 Data ownership

- **Status:** APPROVED
- **Context:** One database, many contexts
- **Problem:** Who may write what
- **Architectural drivers:** AD-05, AD-08
- **Constraints:** Atomic evidence required
- **Options considered:** Shared tables; schema per context; database per context
- **Evaluation criteria:** Integrity, atomicity
- **Trade-off analysis:** Separate databases break local atomicity
- **Decision:** Schema per context, owner-only access, ports for evidence and outbox
- **Rationale:** Ownership with atomicity
- **Consequences:** Run-time role is shared within a process
- **Security implications:** Ownership is enforced by tests, not database grants, inside a process
- **Reliability implications:** One transaction keeps state and evidence together
- **Data implications:** Clear writers; cross-schema transaction only through ports
- **Operational implications:** One migration pipeline
- **Migration implications:** A schema can move out with events replacing the port
- **Verification requirements:** SQL access and dependency tests
- **Approval authority:** Project Owner
- **Supersession:** New

### ADR-021 Communication patterns

- **Status:** APPROVED
- **Context:** Mixed synchronous and asynchronous needs
- **Problem:** Which style when
- **Architectural drivers:** AD-06, AD-11
- **Constraints:** No broker
- **Options considered:** All synchronous; all events; mixed
- **Evaluation criteria:** Coupling, clarity, failure
- **Trade-off analysis:** Events hide immediate answers; calls couple availability
- **Decision:** Typed calls inside a process, outbox events to inform, REST for clients
- **Rationale:** Simplest that keeps failures explicit
- **Consequences:** Contract discipline
- **Security implications:** Internal events carry references only
- **Reliability implications:** At-least-once handling
- **Data implications:** Eventual read models
- **Operational implications:** Lag monitoring
- **Migration implications:** Broker can consume the outbox
- **Verification requirements:** Contract tests
- **Approval authority:** Project Owner
- **Supersession:** New

### ADR-004 Event architecture

- **Status:** APPROVED
- **Context:** State changes must be announced
- **Problem:** Avoid dual writes
- **Architectural drivers:** AD-06
- **Constraints:** No broker without need
- **Options considered:** Outbox; direct publish; broker
- **Evaluation criteria:** Loss safety
- **Trade-off analysis:** Polling load against lost events
- **Decision:** Outbox and consumer inbox in PostgreSQL
- **Rationale:** No loss on crash
- **Consequences:** At-least-once
- **Security implications:** Dispatcher reads envelope across tenants
- **Reliability implications:** Parked events need care
- **Data implications:** No personal data in events
- **Operational implications:** Lag to watch
- **Migration implications:** Broker later
- **Verification requirements:** Duplicate and crash tests
- **Approval authority:** Project Owner
- **Supersession:** Restates Phase 0 ADR-004

### ADR-011 API and contract strategy

- **Status:** APPROVED
- **Context:** Web client and integrators
- **Problem:** How contracts are defined
- **Architectural drivers:** AD-15, AD-16
- **Constraints:** One language
- **Options considered:** REST and OpenAPI; GraphQL; RPC
- **Evaluation criteria:** Tooling, clarity
- **Trade-off analysis:** GraphQL complicates per-field authorization
- **Decision:** REST with OpenAPI; JSON Schema for events and model outputs
- **Rationale:** Common, checkable
- **Consequences:** Generated client
- **Security implications:** Route-level permissions
- **Reliability implications:** None
- **Data implications:** None
- **Operational implications:** Breaking-change gate
- **Migration implications:** Version by path
- **Verification requirements:** Contract diff in CI
- **Approval authority:** Project Owner
- **Supersession:** Restates Phase 0 ADR-011

### ADR-003 Tenant isolation

- **Status:** APPROVED
- **Context:** Multi-tenant transactional system
- **Problem:** How tenants are separated
- **Architectural drivers:** AD-01
- **Constraints:** Forced RLS behaviour of PostgreSQL
- **Options considered:** Shared with RLS; schema per tenant; database per tenant
- **Evaluation criteria:** Isolation, operations, migration
- **Trade-off analysis:** Weaker isolation than separate databases for much lower operations
- **Decision:** Shared tables, forced RLS, non-owner role, tenant in every key
- **Rationale:** Enforced below application code and testable
- **Consequences:** Every job and connection must set tenant context
- **Security implications:** Superuser and BYPASSRLS still bypass
- **Reliability implications:** A missing setting returns nothing rather than everything
- **Data implications:** Composite keys everywhere; a policy mistake affects all
- **Operational implications:** Per-transaction tenant context
- **Migration implications:** Tenant can move to its own database
- **Verification requirements:** Two-tenant suite per path
- **Approval authority:** Project Owner
- **Supersession:** Restates Phase 0 ADR-003

### ADR-022 AI architecture boundaries

- **Status:** APPROVED
- **Context:** Models are untrusted and persuasive
- **Problem:** Keep AI from authority
- **Architectural drivers:** AD-03, AD-10
- **Constraints:** Constitution INV-003, INV-015
- **Options considered:** AI calls tools that write; AI proposes only; no AI
- **Evaluation criteria:** Containment against automation speed
- **Trade-off analysis:** Proposal only costs some automation
- **Decision:** Intelligence modules have no path to execution; one gateway; read-only tools
- **Rationale:** Structural rather than prompt-based control
- **Consequences:** Some automation is given up
- **Security implications:** Injection cannot execute
- **Reliability implications:** Humans can continue without AI
- **Data implications:** Model data minimized
- **Operational implications:** Evaluation upkeep
- **Migration implications:** Any write tool needs a new ADR and gate
- **Verification requirements:** Dependency rule and red team
- **Approval authority:** Project Owner
- **Supersession:** New

### ADR-023 Decision and authorization boundaries

- **Status:** APPROVED
- **Context:** Policy, approval and limits interact
- **Problem:** One or two contexts
- **Architectural drivers:** AD-02
- **Constraints:** Limits must be atomic with authorization
- **Options considered:** Separate policy and authorization services; one context
- **Evaluation criteria:** Consistency, separation of duties
- **Trade-off analysis:** Merged context risks a large module; kept as two inner modules
- **Decision:** One Decision Authority context with policy and authorization modules
- **Rationale:** Atomic reservation and evidence
- **Consequences:** One module holds policy, approval and limits
- **Security implications:** Separation of duties inside one decision path
- **Reliability implications:** Limit rows contend under load
- **Data implications:** Policy and limits owned here
- **Operational implications:** Policy publication and approval queues to run
- **Migration implications:** Splitting needs a reservation protocol
- **Verification requirements:** Concurrency and bypass tests
- **Approval authority:** Project Owner
- **Supersession:** New

### ADR-005 Workflow orchestration

- **Status:** APPROVED
- **Context:** Waits of hours to days
- **Problem:** What keeps process state
- **Architectural drivers:** AD-06
- **Constraints:** Recovery must be testable
- **Options considered:** Temporal; PostgreSQL state machine; cloud service
- **Evaluation criteria:** Recovery, versioning, cost
- **Trade-off analysis:** Engine adds operations; own machine adds correctness burden
- **Decision:** Domain and effect state stay in our tables behind an engine port; engine choice DEFERRED to a spike before Phase 17
- **Rationale:** Replaceable engine and independent safety
- **Consequences:** A spike is required before Phase 17
- **Security implications:** History must hold references only
- **Reliability implications:** Effect safety does not depend on the engine
- **Data implications:** No business truth in the engine
- **Operational implications:** An engine adds something to operate
- **Migration implications:** Port allows replacement
- **Verification requirements:** Crash at every step
- **Approval authority:** Project Owner
- **Supersession:** Restates Phase 0 ADR-005

### ADR-024 Execution architecture

- **Status:** APPROVED
- **Context:** External effects can be lost or repeated
- **Problem:** How effects are made safe
- **Architectural drivers:** AD-06, AD-07
- **Constraints:** Providers differ in idempotency and read-back
- **Options considered:** Call from workflow; gateway with intent; provider-only idempotency
- **Evaluation criteria:** Duplicate safety, honesty
- **Trade-off analysis:** More states and reads for safety
- **Decision:** Intent-keyed gateway with a persisted dispatching state and separate verifier
- **Rationale:** Crash never looks like not sent
- **Consequences:** Unknown outcomes need people
- **Security implications:** Single holder of write capability
- **Reliability implications:** No retry without a read or provider key
- **Data implications:** Intent and attempts owned by BC-11
- **Operational implications:** Reconciliation queue
- **Migration implications:** Connector added behind the port
- **Verification requirements:** Lost-response and duplicate simulation
- **Approval authority:** Project Owner
- **Supersession:** New

### ADR-025 Evidence architecture

- **Status:** APPROVED
- **Context:** Disputes and audits
- **Problem:** How history is kept
- **Architectural drivers:** AD-08, AD-10
- **Constraints:** Erasure duties
- **Options considered:** Logs; event sourcing; append-only ledger
- **Evaluation criteria:** Integrity, erasure, cost
- **Trade-off analysis:** Atomic append serializes per tenant
- **Decision:** Hash-chained insert-only ledger written in the state transaction, checkpoints exported; erasure as ADR-009
- **Rationale:** Evidence cannot silently differ from state
- **Consequences:** Appends serialize per tenant
- **Security implications:** Tamper evident, not tamper proof
- **Reliability implications:** Ledger failure halts consequential actions
- **Data implications:** No clear personal data
- **Operational implications:** Verifier job and keys
- **Migration implications:** Partition by tenant and time
- **Verification requirements:** Tamper and write-failure tests
- **Approval authority:** Project Owner
- **Supersession:** Builds on ADR-009

### ADR-026 Integration architecture

- **Status:** APPROVED
- **Context:** Several provider kinds
- **Problem:** How external systems connect
- **Architectural drivers:** AD-16
- **Constraints:** No integration approved
- **Options considered:** Direct calls from modules; connector port with adapters; integration platform
- **Evaluation criteria:** Isolation, extensibility
- **Trade-off analysis:** A port costs design before the second adapter
- **Decision:** Connector port and anti-corruption adapters; read and write credentials separated where the provider allows
- **Rationale:** Provider change stays local
- **Consequences:** Adapter upkeep and version pins
- **Security implications:** Egress allow-list; separated credentials
- **Reliability implications:** Per-connector breakers
- **Data implications:** Observations, not copies
- **Operational implications:** Each provider needs monitoring
- **Migration implications:** New adapter behind the port
- **Verification requirements:** Simulator and contract suite
- **Approval authority:** Project Owner
- **Supersession:** New

### ADR-027 Deployment topology

- **Status:** APPROVED
- **Context:** Jurisdictions unknown
- **Problem:** Where it runs
- **Architectural drivers:** AD-11, AD-12
- **Constraints:** No multi-region requirement
- **Options considered:** Single region; restore-ready second; multi-region
- **Evaluation criteria:** Availability, residency, cost
- **Trade-off analysis:** Region loss is an outage until restore
- **Decision:** Single region, multiple zones; backups elsewhere only if residency allows
- **Rationale:** No demonstrated need for more
- **Consequences:** Regional outage is accepted
- **Security implications:** Smaller surface
- **Reliability implications:** Survives a zone, not a region
- **Data implications:** One location
- **Operational implications:** Restore drills
- **Migration implications:** Region attribute per tenant
- **Verification requirements:** Restore drill
- **Approval authority:** Project Owner
- **Supersession:** New

### ADR-028 Security boundaries

- **Status:** APPROVED
- **Context:** Money and personal data
- **Problem:** Where trust changes
- **Architectural drivers:** AD-01, AD-09
- **Constraints:** Small team
- **Options considered:** Perimeter only; layered boundaries
- **Evaluation criteria:** Defence in depth, effort
- **Trade-off analysis:** More controls to maintain
- **Decision:** Ten boundaries with server, database and process enforcement
- **Rationale:** No single control carries tenant or money safety
- **Consequences:** More controls to maintain
- **Security implications:** No single control carries tenant or money safety
- **Reliability implications:** Fail closed
- **Data implications:** Role separation limits data access
- **Operational implications:** Access reviews
- **Migration implications:** Phase 3 refines the boundaries
- **Verification requirements:** Threat tests
- **Approval authority:** Project Owner
- **Supersession:** New

### ADR-012 Observability architecture

- **Status:** APPROVED
- **Context:** Operators must diagnose
- **Problem:** How signals are produced
- **Architectural drivers:** AD-17
- **Constraints:** Vendor not chosen
- **Options considered:** OpenTelemetry; vendor agents; logs only
- **Evaluation criteria:** Portability, privacy
- **Trade-off analysis:** Instrumentation effort
- **Decision:** OpenTelemetry with tenant and correlation IDs and redaction; backend undecided
- **Rationale:** Portable and testable
- **Consequences:** Instrumentation in every module
- **Security implications:** Telemetry is a leak path, so redaction is mandatory
- **Reliability implications:** Alerting on state age
- **Data implications:** Telemetry is not evidence
- **Operational implications:** Runbooks per alert
- **Migration implications:** Change backend by configuration
- **Verification requirements:** Redaction and trace tests
- **Approval authority:** Project Owner
- **Supersession:** Restates Phase 0 ADR-012

### ADR-029 Architectural fitness enforcement

- **Status:** APPROVED
- **Context:** Architecture drifts
- **Problem:** How rules are kept
- **Architectural drivers:** AD-15
- **Constraints:** No CI exists
- **Options considered:** Review only; automated checks plus review
- **Evaluation criteria:** Coverage, cost
- **Trade-off analysis:** Checks miss intent; reviews miss volume
- **Decision:** Rules in CI from Phase 4, with reviewed exemptions that expire
- **Rationale:** Enforceable or not claimed
- **Consequences:** Rules must be maintained with the code
- **Security implications:** Blocks unsafe changes
- **Reliability implications:** Fewer regressions
- **Data implications:** Schema rules checked
- **Operational implications:** Exemption reviews
- **Migration implications:** Rules evolve by ADR
- **Verification requirements:** Each rule seen to fail once
- **Approval authority:** Project Owner
- **Supersession:** New
