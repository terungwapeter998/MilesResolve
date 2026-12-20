# Bounded Context Catalogue

| Field | Value |
|---|---|
| Document ID | P2-D19 |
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

Deliverable 19; directive §7.3. Fifteen proposed contexts. They are logical ownership boundaries, **not deployables**.

### BC-01: Tenancy and Entitlement

- **Business purpose:** Establish who a tenant is and what it may use
- **Domain classification:** Generic
- **Scope:** Tenant lifecycle, plans, limits of use, usage metering
- **Explicit exclusions:** Authentication; business policy
- **Ubiquitous language:** Tenant, state, plan, entitlement, usage record
- **Primary use cases:** Provision, suspend, offboard, meter
- **Business invariants:** INV-019; usage counted once per source event
- **Aggregate candidates:** Tenant, Subscription, UsageLedger
- **Authoritative data ownership:** Tenants, organizations, subscriptions, entitlements, usage
- **State lifecycle:** provisioning, active, suspended, deprovisioning, deleted
- **Commands accepted:** ProvisionTenant, SuspendTenant, StartOffboarding
- **Events published:** tenant.state_changed, usage.recorded
- **Events consumed:** action.verified, model.invoked
- **API contracts:** IF-15
- **Dependencies:** BC-02
- **Trust boundaries:** Platform staff only; dual approval
- **Tenant responsibilities:** Source of tenant existence and state
- **Failure modes:** Stale state at a worker
- **Recovery behavior:** Re-check state in the same transaction as claim
- **Security responsibilities:** Lifecycle changes attributed
- **Observability requirements:** State changes, quota refusals
- **Verification responsibilities:** Lifecycle and replay tests
- **Upstream and downstream:** Upstream of every context

### BC-02: Identity and Access

- **Business purpose:** Know which person or workload is acting
- **Domain classification:** Generic
- **Scope:** Users, service identities, roles, permissions, exceptional access grants
- **Explicit exclusions:** Customer identity; action authorization
- **Ubiquitous language:** User, membership, role, permission, grant, session
- **Primary use cases:** Sign in, assign role, grant and expire access
- **Business invariants:** INV-002; deny by default
- **Aggregate candidates:** User, Membership, Role, AccessGrant
- **Authoritative data ownership:** Users, memberships, roles, grants
- **State lifecycle:** invited, active, disabled; grant requested, live, expired
- **Commands accepted:** InviteUser, AssignRole, RequestGrant, ApproveGrant
- **Events published:** access.granted, access.revoked
- **Events consumed:** tenant.state_changed
- **API contracts:** IF-17, IF-15
- **Dependencies:** Identity provider, BC-01
- **Trust boundaries:** Provider assertions verified, not trusted for permissions
- **Tenant responsibilities:** Membership binds a user to one tenant per session
- **Failure modes:** Provider outage; stale session
- **Recovery behavior:** No new sessions; revocation checked on consequential paths
- **Security responsibilities:** Authentication strength, grant control
- **Observability requirements:** Sign-in failures, grants, denials
- **Verification responsibilities:** Permission matrix tests
- **Upstream and downstream:** Upstream of all; consumes BC-01

### BC-03: Interaction

- **Business purpose:** Receive and keep what customers and channels say
- **Domain classification:** Supporting
- **Scope:** Channel adapters, ingestion, dedup, conversation correlation, outbound send
- **Explicit exclusions:** Intent; replies authored as decisions
- **Ubiquitous language:** Interaction, conversation, message, channel, delivery
- **Primary use cases:** Receive, deduplicate, correlate, send
- **Business invariants:** INV-006, INV-007 for intake; store before acknowledging
- **Aggregate candidates:** Conversation, Interaction, OutboundMessage
- **Authoritative data ownership:** Raw interactions, messages, channel metadata
- **State lifecycle:** received, stored, processed; outbound queued, sent, delivered, failed
- **Commands accepted:** AcceptInteraction, SendApprovedMessage
- **Events published:** interaction.received, message.delivery_changed
- **Events consumed:** case.reply_requested
- **API contracts:** IF-01, IF-02
- **Dependencies:** BC-01, BC-02, BC-12
- **Trust boundaries:** All inbound content untrusted
- **Tenant responsibilities:** Bind tenant from the verified channel connection
- **Failure modes:** Forgery, redelivery, provider silence
- **Recovery behavior:** Inbox dedup, dead letter, polling
- **Security responsibilities:** Signature, size and rate checks; card redaction
- **Observability requirements:** Ingest lag, rejects, dead letters
- **Verification responsibilities:** Forgery, replay, crash tests
- **Upstream and downstream:** Upstream of BC-05, BC-08

### BC-04: Customer

- **Business purpose:** Know which customer this is, or say it is unknown
- **Domain classification:** Core
- **Scope:** Identity links, verification level, context snapshots, derived signals
- **Explicit exclusions:** End-user staff login; facts of record owned elsewhere
- **Ubiquitous language:** Customer, identifier, link, verification level, context fact, signal
- **Primary use cases:** Resolve, merge, split, assemble context
- **Business invariants:** INV-013; signals are never facts of record
- **Aggregate candidates:** Customer, IdentityLink, ContextSnapshot, Signal
- **Authoritative data ownership:** Customers, identifier links, snapshots, signals
- **State lifecycle:** unknown, ambiguous, matched; link active, split
- **Commands accepted:** ResolveCustomer, MergeCustomers, SplitLink
- **Events published:** customer.resolved, customer.link_changed
- **Events consumed:** interaction.received
- **API contracts:** IF-12
- **Dependencies:** BC-03, BC-12; signals are written in by BC-08
- **Trust boundaries:** Channel identifiers are claims
- **Tenant responsibilities:** Links never cross tenants
- **Failure modes:** False match, stale source
- **Recovery behavior:** Stay ambiguous; reversible merge
- **Security responsibilities:** Field minimization
- **Observability requirements:** Ambiguity, merge reversals, freshness
- **Verification responsibilities:** False-merge set
- **Upstream and downstream:** Upstream of BC-05, BC-08, BC-09

### BC-05: Case

- **Business purpose:** Own the customer issue until it is truly resolved
- **Domain classification:** Core
- **Scope:** Case lifecycle, resolution contract, queues, escalation, human operations, outcome statements
- **Explicit exclusions:** Ticket thread owned by a helpdesk; authorization
- **Ubiquitous language:** Case, resolution contract, queue, escalation, resolved, unresolved
- **Primary use cases:** Open, assign, escalate, request resolution, communicate
- **Business invariants:** MRS-MIS-004; resolved only on contract evidence; INV-020
- **Aggregate candidates:** Case, ResolutionContract, QueueItem
- **Authoritative data ownership:** Cases, contracts, assignments
- **State lifecycle:** new, open, waiting, escalated, resolved, closed, reopened
- **Commands accepted:** OpenCase, Assign, Escalate, RequestAction, CloseCase
- **Events published:** case.opened, case.state_changed, case.reply_requested
- **Events consumed:** interaction.received, recommendation.proposed, action.state_changed
- **API contracts:** IF-01, IF-10
- **Dependencies:** BC-03, BC-04, BC-10
- **Trust boundaries:** Agent input is authenticated but not authority beyond role
- **Tenant responsibilities:** Queues and search tenant scoped
- **Failure modes:** Stuck case, premature close
- **Recovery behavior:** Age alerts; reopen; needs_human queue
- **Security responsibilities:** Permission checks per case
- **Observability requirements:** Age by state, reopen rate
- **Verification responsibilities:** State machine and message wording tests
- **Upstream and downstream:** Downstream of BC-03, BC-04; upstream of BC-10

### BC-06: Knowledge

- **Business purpose:** Provide current, permitted, attributable knowledge
- **Domain classification:** Supporting
- **Scope:** Source registry, ingestion, versions, publication, retrieval index
- **Explicit exclusions:** Granting permission; business rules
- **Ubiquitous language:** Source, document, version, passage, publication, withdrawal
- **Primary use cases:** Register, ingest, publish, withdraw, retrieve
- **Business invariants:** INV-014
- **Aggregate candidates:** Source, Document, DocumentVersion
- **Authoritative data ownership:** Documents, versions, chunks, embeddings
- **State lifecycle:** draft, in review, published, expired, withdrawn
- **Commands accepted:** RegisterSource, Publish, Withdraw
- **Events published:** knowledge.published, knowledge.withdrawn
- **Events consumed:** tenant.state_changed
- **API contracts:** IF-13
- **Dependencies:** BC-02, BC-07, BC-12
- **Trust boundaries:** Document content untrusted even when owned
- **Tenant responsibilities:** Access filter applied inside the query
- **Failure modes:** Poisoning, stale content, index lag
- **Recovery behavior:** Withdraw version; rebuild index
- **Security responsibilities:** Source ownership and access rules
- **Observability requirements:** Freshness, empty results, lag
- **Verification responsibilities:** Retrieval evaluation and deletion tests
- **Upstream and downstream:** Upstream of BC-08

### BC-07: AI Runtime

- **Business purpose:** Govern every model call
- **Domain classification:** Supporting
- **Scope:** Gateway, provider adapters, model registry, prompt versions, schemas, budgets, evaluation
- **Explicit exclusions:** Business meaning of outputs; tool execution
- **Ubiquitous language:** Invocation, model version, prompt version, schema, budget, evaluation run
- **Primary use cases:** Invoke, validate, promote, limit
- **Business invariants:** INV-015; MRS-AI-003
- **Aggregate candidates:** ModelRegistration, PromptTemplate, Invocation, EvaluationRun
- **Authoritative data ownership:** Registry, prompts, invocation records, evaluations
- **State lifecycle:** model candidate, approved, retired
- **Commands accepted:** Invoke, PromoteModel, SetBudget
- **Events published:** model.invoked
- **Events consumed:** none
- **API contracts:** IF-04, IF-18
- **Dependencies:** BC-01, providers
- **Trust boundaries:** Providers untrusted; data leaves the platform here
- **Tenant responsibilities:** Budget and data terms per tenant
- **Failure modes:** Outage, malformed output, drift, cost spike
- **Recovery behavior:** Bounded retry, approved fallback, human handling
- **Security responsibilities:** Redaction, egress control
- **Observability requirements:** Latency, tokens, cost, schema failures
- **Verification responsibilities:** Schema, fault and evaluation gates
- **Upstream and downstream:** Upstream of BC-06, BC-08

### BC-08: Resolution Intelligence

- **Business purpose:** Understand the request and propose a resolution
- **Domain classification:** Core
- **Scope:** Intent and entity extraction, recommendation, read-only agent orchestration, tool registry
- **Explicit exclusions:** Deciding, approving, executing, verifying
- **Ubiquitous language:** Intent, extraction, uncertainty, recommendation, proposed action, tool
- **Primary use cases:** Classify, extract, draft, recommend
- **Business invariants:** INV-003, INV-015
- **Aggregate candidates:** Extraction, Recommendation, AgentRun, ToolDefinition
- **Authoritative data ownership:** Extractions, recommendations, agent runs
- **State lifecycle:** requested, proposed, used, discarded
- **Commands accepted:** Analyze, Recommend
- **Events published:** recommendation.proposed
- **Events consumed:** interaction.received, customer.resolved
- **API contracts:** IF-05, IF-06
- **Dependencies:** BC-04, BC-06, BC-07
- **Trust boundaries:** Every input and output untrusted
- **Tenant responsibilities:** Tools run with the acting principal and tenant
- **Failure modes:** Injection, hallucination, loop
- **Recovery behavior:** Schema rejection, step and cost caps, escalate
- **Security responsibilities:** Tool allow-list and argument validation
- **Observability requirements:** Accept, edit, reject rates; refused calls
- **Verification responsibilities:** Red team and forgery tests
- **Upstream and downstream:** Downstream of BC-04, BC-06; its output is input to BC-09

### BC-09: Decision Authority

- **Business purpose:** Decide what is permitted and grant exact authority
- **Domain classification:** Core
- **Scope:** Policies and versions, evaluation, risk class, limits, authorization, approval, stop switches
- **Explicit exclusions:** Model calls; performing actions
- **Ubiquitous language:** Policy, decision, permit, deny, approval, authorization, limit, stop
- **Primary use cases:** Evaluate, approve, authorize, revoke, stop
- **Business invariants:** INV-004, INV-005, INV-017, INV-018; MRS-DEC-008, MRS-DEC-009
- **Aggregate candidates:** Policy, Decision, Approval, AuthorizedAction, LimitCounter, StopSwitch
- **Authoritative data ownership:** Policies, decisions, approvals, authorizations, limit reservations, stops
- **State lifecycle:** authorized action issued, claimed, consumed, expired, revoked
- **Commands accepted:** Evaluate, Approve, Revoke, SetStop
- **Events published:** decision.made, approval.recorded, action.authorized, stop.changed
- **Events consumed:** recommendation.proposed, policy.published
- **API contracts:** IF-06, IF-07, IF-11
- **Dependencies:** BC-02, BC-05, BC-12 read facts
- **Trust boundaries:** Only trusted deterministic code; proposals untrusted
- **Tenant responsibilities:** Policies per tenant under platform floors
- **Failure modes:** Missing fact, rule conflict, limit race
- **Recovery behavior:** Fail closed; locked reservation; re-evaluate
- **Security responsibilities:** Separation of duties, parameter binding
- **Observability requirements:** Decision mix, denials, approval age
- **Verification responsibilities:** Property, concurrency, tamper tests
- **Upstream and downstream:** Downstream of BC-08, BC-05; upstream of BC-11

### BC-10: Workflow

- **Business purpose:** Drive a case operation to a known end
- **Domain classification:** Supporting
- **Scope:** Instances, steps, timers, waits, retries, compensation requests
- **Explicit exclusions:** Authorization; provider calls
- **Ubiquitous language:** Workflow, step, timer, wait, compensation
- **Primary use cases:** Start, wait, resume, cancel, compensate
- **Business invariants:** INV-006, INV-016
- **Aggregate candidates:** WorkflowInstance, Timer
- **Authoritative data ownership:** Workflow state and history
- **State lifecycle:** running, waiting, completed, cancelled, needs_human
- **Commands accepted:** Start, Signal, Cancel
- **Events published:** workflow.state_changed
- **Events consumed:** action.authorized, approval.recorded, action.state_changed
- **API contracts:** IF-10
- **Dependencies:** BC-09, BC-11
- **Trust boundaries:** Trusted internal; payloads are references
- **Tenant responsibilities:** Tenant set per task
- **Failure modes:** Crash, stuck instance, definition change
- **Recovery behavior:** Resume from persisted state; age alerts
- **Security responsibilities:** No credentials
- **Observability requirements:** Age by state, retries, stuck count
- **Verification responsibilities:** Crash at every step, version tests
- **Upstream and downstream:** Orchestrates BC-09 and BC-11

### BC-11: Execution and Verification

- **Business purpose:** Perform authorized effects once and establish what happened
- **Domain classification:** Core
- **Scope:** Business intent, attempts, gateway, verification reads, reconciliation
- **Explicit exclusions:** Policy; canonical data of external systems
- **Ubiquitous language:** Intent, attempt, acknowledgement, verification, unknown, reconciliation
- **Primary use cases:** Claim, dispatch, verify, reconcile
- **Business invariants:** INV-007, INV-008, INV-009
- **Aggregate candidates:** BusinessIntent, ActionAttempt, Verification
- **Authoritative data ownership:** Intents, attempts, verifications
- **State lifecycle:** authorized, dispatching, acknowledged, verified, rejected, unknown, reconciling, failed_no_effect, needs_human
- **Commands accepted:** Dispatch, Verify, Reconcile
- **Events published:** action.state_changed
- **Events consumed:** action.authorized, provider.event_observed
- **API contracts:** IF-07, IF-08
- **Dependencies:** BC-09, BC-12, BC-13
- **Trust boundaries:** Sole holder of write capability, in the worker process
- **Tenant responsibilities:** Credential chosen by tenant of the authorization
- **Failure modes:** Timeout, partial effect, duplicate, rate limit
- **Recovery behavior:** Reconcile before retry; circuit breaker
- **Security responsibilities:** Credential use and egress control
- **Observability requirements:** Unknown count and age, duplicates
- **Verification responsibilities:** Simulator, lost-response, duplicate tests
- **Upstream and downstream:** Downstream of BC-09; upstream of BC-05, BC-13

### BC-12: Integration

- **Business purpose:** Translate external systems into our terms
- **Domain classification:** Supporting
- **Scope:** Connections, adapters, anti-corruption mapping, webhooks from business systems, read access
- **Explicit exclusions:** Owning external facts; deciding writes
- **Ubiquitous language:** Connection, adapter, external reference, observation
- **Primary use cases:** Connect, read, map, receive provider events
- **Business invariants:** MRS-INT-002, MRS-INT-010
- **Aggregate candidates:** Connection, CredentialRef, ExternalObservation
- **Authoritative data ownership:** Connection config, credential references, observations
- **State lifecycle:** connected, degraded, revoked
- **Commands accepted:** Connect, Revoke, Fetch
- **Events published:** provider.event_observed, connection.health_changed
- **Events consumed:** tenant.state_changed
- **API contracts:** IF-02, IF-08, IF-12
- **Dependencies:** External providers, secret store
- **Trust boundaries:** Provider data untrusted until authenticated and mapped
- **Tenant responsibilities:** One connection belongs to one tenant
- **Failure modes:** Schema change, outage, token expiry
- **Recovery behavior:** Versioned adapters; polling; re-consent
- **Security responsibilities:** Credential custody, egress allow-list
- **Observability requirements:** Error rate, limits, freshness
- **Verification responsibilities:** Contract and simulator suite
- **Upstream and downstream:** Serves BC-04, BC-09, BC-11

### BC-13: Evidence and Audit

- **Business purpose:** Preserve attributable history
- **Domain classification:** Core
- **Scope:** Ledger, chain verification, audit queries, subject keys, checkpoints
- **Explicit exclusions:** Current business state
- **Ubiquitous language:** Entry, chain, checkpoint, correction, reconstruction
- **Primary use cases:** Append, verify, reconstruct
- **Business invariants:** INV-010, INV-011, INV-016
- **Aggregate candidates:** LedgerChain, LedgerEntry, Checkpoint, SubjectKeyRef
- **Authoritative data ownership:** Evidence and audit records
- **State lifecycle:** appended only
- **Commands accepted:** Append, Correct, VerifyChain
- **Events published:** evidence.checkpointed
- **Events consumed:** all consequential events
- **API contracts:** IF-09, IF-14
- **Dependencies:** Database, key service
- **Trust boundaries:** Insert-only; reads separately permissioned
- **Tenant responsibilities:** One chain per tenant
- **Failure modes:** Write failure, tampering, chain contention
- **Recovery behavior:** Block dispatch; verify; linked correction
- **Security responsibilities:** Integrity and key custody
- **Observability requirements:** Append latency, verification results
- **Verification responsibilities:** Tamper and write-failure tests
- **Upstream and downstream:** Downstream of all consequential contexts

### BC-14: Insight

- **Business purpose:** Measure outcomes honestly
- **Domain classification:** Supporting
- **Scope:** Metric definitions, projections, reports, exports
- **Explicit exclusions:** Operational writes; causal claims without analysis
- **Ubiquitous language:** Metric, projection, definition version, export
- **Primary use cases:** Compute, report, export
- **Business invariants:** MRS-SYS-002
- **Aggregate candidates:** MetricDefinition, Projection
- **Authoritative data ownership:** Projections and definitions
- **State lifecycle:** building, current, rebuilding
- **Commands accepted:** Rebuild, Export
- **Events published:** none
- **Events consumed:** domain events
- **API contracts:** IF-14
- **Dependencies:** Event store
- **Trust boundaries:** Derived data only
- **Tenant responsibilities:** Every query tenant filtered
- **Failure modes:** Lag, double count, drift
- **Recovery behavior:** Rebuild from events
- **Security responsibilities:** Export permission
- **Observability requirements:** Projection lag, recompute difference
- **Verification responsibilities:** Recomputation and isolation tests
- **Upstream and downstream:** Downstream of all; upstream of none

### BC-15: Governance and Operations

- **Business purpose:** Control configuration, privacy duties and change
- **Domain classification:** Generic
- **Scope:** Config versions, retention, legal hold, erasure requests, incidents
- **Explicit exclusions:** Tenant business decisions
- **Ubiquitous language:** Config version, retention rule, hold, erasure request, incident
- **Primary use cases:** Publish config, hold, erase, record incident
- **Business invariants:** MRS-GOV-002, MRS-GOV-029, MRS-GOV-030
- **Aggregate candidates:** ConfigVersion, RetentionRule, LegalHold, PrivacyRequest, Incident
- **Authoritative data ownership:** Config, retention, holds, privacy requests, incidents
- **State lifecycle:** draft, approved, live, rolled back
- **Commands accepted:** PublishConfig, PlaceHold, RequestErasure
- **Events published:** config.published, privacy.erasure_requested
- **Events consumed:** security events
- **API contracts:** IF-15
- **Dependencies:** BC-02, BC-13
- **Trust boundaries:** Privileged; dual control
- **Tenant responsibilities:** Tenant settings only within floors
- **Failure modes:** Bad config, partial erasure
- **Recovery behavior:** Roll back; resume erasure with per-context confirmations
- **Security responsibilities:** Privileged access governance
- **Observability requirements:** Config changes, request deadlines
- **Verification responsibilities:** Rollback and erasure tests
- **Upstream and downstream:** Supplies config to all; depends on no core context
