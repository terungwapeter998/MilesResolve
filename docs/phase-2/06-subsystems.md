# Twelve-Subsystem Architecture Specification

| Field | Value |
|---|---|
| Document ID | P2-D12 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | ADR-019 |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 12; directive §9. Extends `docs/phase-0/14-subsystems.md` (13 attributes) to the full specification. **PROPOSED; nothing is implemented.** S1 to S12 are logical; see `07-runtime-deployment.md` for processes.

### S1 Universal Interaction Gateway

- **Mission:** Accept and send customer communications reliably
- **Business responsibility:** No request is lost or forged
- **Logical plane:** Interaction
- **Domain ownership:** BC-03
- **Scope:** Intake, dedup, correlation, outbound send
- **Exclusions:** Intent, business decisions, reply authorship
- **Internal components:** Channel adapters, intake API, inbox, sender
- **Interfaces:** IF-01, IF-02
- **Data ownership:** Raw interactions, messages, channel metadata
- **Authoritative state:** Accepted or rejected input; delivery state of outbound
- **Input contracts:** IF-02 signed webhook and email
- **Output contracts:** interaction.received
- **Command handling:** AcceptInteraction, SendApprovedMessage
- **Event handling:** Publishes interaction.received; consumes case.reply_requested
- **Dependencies:** S12, S9 connections
- **Authentication:** Provider signature; user session for workspace sends
- **Authorization:** Send only messages bound to a case and an allowed template or approval
- **Tenant isolation:** Tenant from the channel connection, never from payload
- **AI interaction boundary:** Content is data; no model call at intake
- **Failure modes:** Forged, duplicate, oversized, poison, provider silent
- **Retry and recovery:** Inbox dedup, dead letter and redrive, poll to fill gaps
- **Observability:** Ingest lag, rejects, dead letters, send failures
- **Security controls:** Signature, replay, size, rate, card redaction
- **Performance:** Acknowledge after one durable write
- **Scaling:** Stateless intake; queue depth drives workers
- **Deployment:** API process for intake, worker for send
- **Verification:** Forgery, replay, duplicate, crash tests
- **Decision records:** ADR-021, ADR-026

### S2 Customer Identity and Context

- **Mission:** Know the customer or say unknown
- **Business responsibility:** Prevent wrong disclosure and action
- **Logical plane:** Intelligence
- **Domain ownership:** BC-04
- **Scope:** Resolution, linking, context assembly
- **Exclusions:** Staff login, predictions, decisions
- **Internal components:** Matcher, link store, context assembler
- **Interfaces:** IF-12
- **Data ownership:** Customers, links, snapshots
- **Authoritative state:** Identity links
- **Input contracts:** IF-12 query; interaction events
- **Output contracts:** customer.resolved
- **Command handling:** ResolveCustomer, Merge, Split
- **Event handling:** Consumes interaction.received; publishes link changes
- **Dependencies:** S1, S9, S12
- **Authentication:** Workload identity; user session
- **Authorization:** Field-level read permission; merge permission
- **Tenant isolation:** Tenant key on every link
- **AI interaction boundary:** Models may suggest candidates only
- **Failure modes:** False match, stale source, source down
- **Retry and recovery:** Stay ambiguous; reversible merge; re-read
- **Observability:** Ambiguity, reversals, freshness
- **Security controls:** Minimization and access filters
- **Performance:** Context assembly is latency sensitive
- **Scaling:** Scale reads; cache with tenant key and age
- **Deployment:** API and worker
- **Verification:** False-merge set, isolation tests
- **Decision records:** ADR-019, ADR-020

### S3 Customer Intelligence

- **Mission:** Derive labelled signals from history
- **Business responsibility:** Help people prioritize
- **Logical plane:** Intelligence
- **Domain ownership:** BC-04
- **Scope:** Sentiment, urgency, repeat contact, history
- **Exclusions:** Facts of record, authorization, merges
- **Internal components:** Signal jobs in the resolution module, signal store in the customer module
- **Interfaces:** IF-12
- **Data ownership:** Derived signals with provenance
- **Authoritative state:** None: signals are advisory
- **Input contracts:** Domain events
- **Output contracts:** signal.updated
- **Command handling:** ComputeSignals
- **Event handling:** Consumes interaction and case events
- **Dependencies:** S2 for storage; computed via S5 from the resolution module
- **Authentication:** Workload identity
- **Authorization:** Purpose limitation per signal
- **Tenant isolation:** Tenant scoped jobs and storage
- **AI interaction boundary:** Signals are untrusted model output
- **Failure modes:** Missing, stale, biased
- **Retry and recovery:** Continue without; rebuild from events
- **Observability:** Age, coverage, drift
- **Security controls:** No sensitive inference without approval
- **Performance:** Asynchronous; never on the critical path
- **Scaling:** Backlog tolerant
- **Deployment:** Worker
- **Verification:** Provenance and labelling checks
- **Decision records:** ADR-022

### S4 Knowledge Intelligence

- **Mission:** Give current permitted knowledge
- **Business responsibility:** Grounded answers
- **Logical plane:** Intelligence
- **Domain ownership:** BC-06
- **Scope:** Registry, ingestion, versions, retrieval
- **Exclusions:** Granting permission; obeying document text
- **Internal components:** Ingestors, version store, index, retriever
- **Interfaces:** IF-13
- **Data ownership:** Documents, versions, chunks, embeddings
- **Authoritative state:** Publication state
- **Input contracts:** Registered sources
- **Output contracts:** knowledge.published, withdrawn; cited passages or none
- **Command handling:** Publish, Withdraw, Retrieve
- **Event handling:** Publishes publication events
- **Dependencies:** S5, S12
- **Authentication:** User or workload identity
- **Authorization:** Document access rule applied in query
- **Tenant isolation:** Tenant and access filter before ranking
- **AI interaction boundary:** Passages are untrusted context
- **Failure modes:** Poisoned, stale, missing, low filtered recall
- **Retry and recovery:** Withdraw version; rebuild index; decline
- **Observability:** Freshness, empty results, index lag
- **Security controls:** Source allow-list, file scanning
- **Performance:** Measure recall and latency together
- **Scaling:** Partition by tenant if measured need
- **Deployment:** API for retrieval, worker for ingestion
- **Verification:** Evaluation, cross-tenant, deletion tests
- **Decision records:** ADR-006, ADR-022

### S5 AI Model Gateway

- **Mission:** Be the only route to models
- **Business responsibility:** Control data leaving and spend
- **Logical plane:** Intelligence
- **Domain ownership:** BC-07
- **Scope:** Invoke, validate, registry, budgets, routing
- **Exclusions:** Business logic, tool execution, decisions
- **Internal components:** Adapters, registry, validator, budget meter
- **Interfaces:** IF-04, IF-18
- **Data ownership:** Registry, prompts, invocations
- **Authoritative state:** Which model and prompt versions are usable
- **Input contracts:** Typed request
- **Output contracts:** Validated result or typed failure; model.invoked
- **Command handling:** Invoke, Promote, SetBudget
- **Event handling:** Publishes model.invoked
- **Dependencies:** Providers, S12
- **Authentication:** Workload identity in; provider key out
- **Authorization:** Only registered use cases may call
- **Tenant isolation:** Tenant tag, budget and data terms per call
- **AI interaction boundary:** This is the boundary; outputs untrusted
- **Failure modes:** Outage, timeout, malformed, budget, drift
- **Retry and recovery:** Bounded retry, approved fallback, human
- **Observability:** Latency, tokens, cost, schema failures
- **Security controls:** Redaction, egress allow-list, no business credentials
- **Performance:** Provider latency dominates
- **Scaling:** Concurrency limits per tenant
- **Deployment:** Module now; candidate for extraction
- **Verification:** Fault, schema and evaluation gates
- **Decision records:** ADR-022, ADR-017

### S6 Decision Intelligence

- **Mission:** Propose a structured resolution
- **Business responsibility:** Reduce agent effort
- **Logical plane:** Intelligence
- **Domain ownership:** BC-08
- **Scope:** Understanding, recommendation, read-only agents
- **Exclusions:** Deciding, approving, executing
- **Internal components:** Extractors, planner, tool registry, recommender
- **Interfaces:** IF-05, IF-06
- **Data ownership:** Extractions, recommendations, agent runs
- **Authoritative state:** None
- **Input contracts:** Context and passages
- **Output contracts:** recommendation.proposed
- **Command handling:** Analyze, Recommend
- **Event handling:** Consumes interaction and identity events
- **Dependencies:** S2, S4, S5
- **Authentication:** Acts as the requesting principal
- **Authorization:** Read-only tools within that principal permissions
- **Tenant isolation:** Context built per tenant and per case
- **AI interaction boundary:** Untrusted in and out; step and cost caps
- **Failure modes:** Invalid, unsupported, injected, loops
- **Retry and recovery:** Discard and escalate; manual handling
- **Observability:** Accept, edit, reject, refused tool calls
- **Security controls:** Tool allow-list, argument validation
- **Performance:** Not on critical path for manual work
- **Scaling:** Queue per tenant
- **Deployment:** Worker
- **Verification:** Red team, forgery, evaluation
- **Decision records:** ADR-022

### S7 Deterministic Policy and Authorization

- **Mission:** Decide what is permitted
- **Business responsibility:** Protect money and accounts
- **Logical plane:** Decision Authority
- **Domain ownership:** BC-09
- **Scope:** Rules, decisions, approvals, limits, stops
- **Exclusions:** Model calls, performing actions
- **Internal components:** Evaluator, policy store, approval service, limit counters, stop registry
- **Interfaces:** IF-06, IF-07, IF-11
- **Data ownership:** Policies, decisions, approvals, authorizations, limits, stops
- **Authoritative state:** Sole business authorization
- **Input contracts:** Proposals and trusted facts
- **Output contracts:** Permit, deny or require approval; authorized action
- **Command handling:** Evaluate, Approve, Revoke, SetStop
- **Event handling:** Publishes decision, approval, authorization, stop events
- **Dependencies:** BC-02, S12, fact ports
- **Authentication:** User with strong authentication for approval
- **Authorization:** Role, limit, separation of duties
- **Tenant isolation:** Policy and limits keyed by tenant
- **AI interaction boundary:** Accepts proposals as claims only; no code dependency on S5 or S6
- **Failure modes:** Missing fact, conflict, limit race, store down
- **Retry and recovery:** Fail closed; locked reservation; re-evaluate at dispatch
- **Observability:** Decision mix, denials, approval age
- **Security controls:** Parameter binding, expiry, revocation
- **Performance:** Short transactions; limit rows are a contention point
- **Scaling:** Per-tenant contention, not global
- **Deployment:** API and worker modules
- **Verification:** Property, concurrency, tamper, bypass tests
- **Decision records:** ADR-023, ADR-007

### S8 Durable Workflow Orchestration

- **Mission:** Drive operations to a known end
- **Business responsibility:** No forgotten work
- **Logical plane:** Execution
- **Domain ownership:** BC-10
- **Scope:** State, timers, waits, retries, compensation requests
- **Exclusions:** Authorization; provider calls
- **Internal components:** Engine port, instance store, timer service
- **Interfaces:** IF-10
- **Data ownership:** Instances and history
- **Authoritative state:** Workflow state
- **Input contracts:** Events and approvals
- **Output contracts:** workflow.state_changed
- **Command handling:** Start, Signal, Cancel
- **Event handling:** Consumes authorization, approval, action events
- **Dependencies:** S7, S9, S10
- **Authentication:** Workload identity
- **Authorization:** May request dispatch only for an authorized action
- **Tenant isolation:** Tenant set per task
- **AI interaction boundary:** None
- **Failure modes:** Crash, stuck, version change, duplicate event
- **Retry and recovery:** Resume from state; age alerts; needs_human
- **Observability:** Age by state, retries, stuck
- **Security controls:** No credentials; references in history
- **Performance:** Timer accuracy, scheduling delay
- **Scaling:** Partition workers by tenant load
- **Deployment:** Worker process
- **Verification:** Crash at every step, version tests
- **Decision records:** ADR-005

### S9 Integration Fabric and Execution Gateway

- **Mission:** Perform and observe external effects safely
- **Business responsibility:** One effect per intent, honest outcome
- **Logical plane:** Execution
- **Domain ownership:** BC-11 and BC-12
- **Scope:** Adapters, gateway, verification, reconciliation
- **Exclusions:** Policy; external truth
- **Internal components:** Connector port, adapters, gateway, verifier, reconciler
- **Interfaces:** IF-07, IF-08
- **Data ownership:** Connections, credential refs, intents, attempts, verifications
- **Authoritative state:** Whether an attempt was made; whether an outcome is verified
- **Input contracts:** Authorized action; provider events
- **Output contracts:** action.state_changed, provider.event_observed
- **Command handling:** Dispatch, Verify, Reconcile
- **Event handling:** Consumes action.authorized and provider events
- **Dependencies:** S7, S10, S12, providers, secret store
- **Authentication:** Per-tenant provider credential
- **Authorization:** Re-checks authorization, stop and tenant state at claim
- **Tenant isolation:** Credential selected by authorization tenant
- **AI interaction boundary:** No model code may link to it
- **Failure modes:** Timeout, partial, duplicate, rate limit, stolen credential
- **Retry and recovery:** Reconcile before retry; breaker; rotate
- **Observability:** Unknown count and age, error rate
- **Security controls:** Write credentials only in worker; egress allow-list
- **Performance:** Provider latency and limits
- **Scaling:** Per-connector bulkheads
- **Deployment:** Worker; read adapters also in API
- **Verification:** Simulator, lost-response, duplicate, egress tests
- **Decision records:** ADR-024, ADR-026

### S10 Execution Ledger and Evidence

- **Mission:** Preserve attributable history
- **Business responsibility:** Answer why something happened
- **Logical plane:** Data and Evidence
- **Domain ownership:** BC-13
- **Scope:** Append, chain, verify, reconstruct, key references
- **Exclusions:** Current state; erasable personal data in clear
- **Internal components:** Append port, chain store, verifier job, audit queries
- **Interfaces:** IF-09, IF-14
- **Data ownership:** Ledger entries, checkpoints
- **Authoritative state:** History of what happened
- **Input contracts:** Records from S7, S8, S9 and admin actions
- **Output contracts:** Audit query results; evidence.checkpointed
- **Command handling:** Append, Correct, Verify
- **Event handling:** Appended in the caller transaction
- **Dependencies:** Database, key service
- **Authentication:** Workload identity; auditor grant
- **Authorization:** Insert-only; separate read permission
- **Tenant isolation:** One chain per tenant
- **AI interaction boundary:** Model output recorded as proposal only
- **Failure modes:** Write failure, tampering, chain contention
- **Retry and recovery:** Block dispatch; restore and verify; correction entry
- **Observability:** Append latency, verification failures
- **Security controls:** No update or delete grant; external checkpoints
- **Performance:** Serialized append per tenant limits throughput
- **Scaling:** Partition by tenant and time
- **Deployment:** Module; same database
- **Verification:** Tamper, write failure, independent verification
- **Decision records:** ADR-025, ADR-009

### S11 Outcome Analytics

- **Mission:** Measure outcomes honestly
- **Business responsibility:** Prove value
- **Logical plane:** Data and Evidence
- **Domain ownership:** BC-14
- **Scope:** Metrics, projections, reports, export
- **Exclusions:** Operational writes
- **Internal components:** Projectors, metric registry, report API
- **Interfaces:** IF-14
- **Data ownership:** Projections, definitions
- **Authoritative state:** Metric definitions
- **Input contracts:** Domain events
- **Output contracts:** Reports and exports
- **Command handling:** Rebuild, Export
- **Event handling:** Consumes all domain events
- **Dependencies:** S10, outbox
- **Authentication:** User session
- **Authorization:** Report and export permission
- **Tenant isolation:** Every query tenant filtered
- **AI interaction boundary:** None
- **Failure modes:** Lag, double count, drift
- **Retry and recovery:** Rebuild from events
- **Observability:** Projection lag, recompute difference
- **Security controls:** Export control, minimization
- **Performance:** Must not load transaction path
- **Scaling:** Read replica only if measured
- **Deployment:** Worker and API
- **Verification:** Recomputation and isolation tests
- **Decision records:** ADR-020

### S12 Reliability and Governance Control Plane

- **Mission:** Keep tenants, configuration and operation controlled
- **Business responsibility:** Governed platform
- **Logical plane:** Platform Control
- **Domain ownership:** BC-01, BC-02, BC-15
- **Scope:** Tenancy, access, config, retention, holds, metering, telemetry, emergency operations
- **Exclusions:** Business decisions on cases
- **Internal components:** Tenant service, access service, config service, privacy jobs, health
- **Interfaces:** IF-15, IF-17
- **Data ownership:** Tenants, users, roles, grants, config, holds, usage
- **Authoritative state:** Tenant lifecycle and platform configuration
- **Input contracts:** Admin commands
- **Output contracts:** tenant.*, access.*, config.published
- **Command handling:** Provision, Suspend, Grant, PublishConfig
- **Event handling:** Publishes lifecycle and config events
- **Dependencies:** Identity provider
- **Authentication:** Multi-factor for privileged users
- **Authorization:** Dual control for risk-raising changes
- **Tenant isolation:** Platform scope separated from tenant data scope
- **AI interaction boundary:** None
- **Failure modes:** Bad config, admin compromise, telemetry loss
- **Retry and recovery:** Roll back; serve reads on last good; deny privileged writes
- **Observability:** Admin actions, alerts
- **Security controls:** Exceptional access grants, recorded actions
- **Performance:** Low volume; reads cached with short expiry
- **Scaling:** Not a scaling driver
- **Deployment:** API and worker
- **Verification:** Privilege, lifecycle, rollback tests
- **Decision records:** ADR-018, ADR-028

## Subsystem authority audit (§9.2)

### S1

- **May decide:** Accept or reject input
- **Must not decide:** Meaning or eligibility
- **May own:** Raw messages
- **May only reference:** Customer, case
- **May initiate:** Intake, approved sends
- **May authorize:** Nothing
- **May execute:** Sends of authorized messages
- **Must produce as evidence:** Receipt and delivery records
- **If unavailable:** Channels retry or are polled; cases continue
- **Independent verification:** Replay and forgery suite

### S2

- **May decide:** Link by deterministic rule
- **Must not decide:** Eligibility
- **May own:** Identity links
- **May only reference:** Orders, payments
- **May initiate:** Source reads
- **May authorize:** Nothing
- **May execute:** Nothing
- **Must produce as evidence:** Link basis and actor
- **If unavailable:** Cases stay unresolved; no consequential action
- **Independent verification:** False-merge set by another reviewer

### S3

- **May decide:** Signal values as advice
- **Must not decide:** Anything consequential
- **May own:** Signals
- **May only reference:** Customer, history
- **May initiate:** Signal jobs
- **May authorize:** Nothing
- **May execute:** Nothing
- **Must produce as evidence:** Model version and inputs
- **If unavailable:** Work continues without signals
- **Independent verification:** Provenance inspection

### S4

- **May decide:** Publication and retrievability
- **Must not decide:** Permission to act
- **May own:** Documents and index
- **May only reference:** Tenant, user
- **May initiate:** Ingestion
- **May authorize:** Nothing
- **May execute:** Nothing
- **Must produce as evidence:** Publication history, retrieval record
- **If unavailable:** Answers escalate; no ungrounded reply
- **Independent verification:** Isolation and withdrawal tests

### S5

- **May decide:** Which model version serves a use case
- **Must not decide:** Business outcome
- **May own:** Registry, invocations
- **May only reference:** Tenant budget
- **May initiate:** Provider calls
- **May authorize:** Nothing
- **May execute:** Model calls only
- **Must produce as evidence:** Invocation and validation record
- **If unavailable:** AI steps go to humans
- **Independent verification:** Fault injection and schema tests

### S6

- **May decide:** What to propose
- **Must not decide:** Eligibility, approval, execution
- **May own:** Recommendations
- **May only reference:** All facts
- **May initiate:** Read-only tool calls
- **May authorize:** Nothing
- **May execute:** Read-only tools
- **Must produce as evidence:** Inputs, sources, versions
- **If unavailable:** Manual handling
- **Independent verification:** Red team

### S7

- **May decide:** Permit, deny, require approval
- **Must not decide:** What happened externally
- **May own:** Policies, decisions, authorizations
- **May only reference:** Facts of record
- **May initiate:** Approval requests, stops
- **May authorize:** Actions within tenant policy and platform floors
- **May execute:** Nothing
- **Must produce as evidence:** Decision with inputs and policy version
- **If unavailable:** No new authorization; fail closed
- **Independent verification:** Replay and property tests

### S8

- **May decide:** Next step and timing
- **Must not decide:** Whether an action is permitted or succeeded
- **May own:** Workflow state
- **May only reference:** Decisions, attempts
- **May initiate:** Dispatch requests
- **May authorize:** Nothing
- **May execute:** Internal steps only
- **Must produce as evidence:** State history
- **If unavailable:** Work pauses with state preserved
- **Independent verification:** Crash tests

### S9

- **May decide:** Attempt and verification state
- **Must not decide:** Eligibility
- **May own:** Intents, attempts, verifications
- **May only reference:** Authorizations, external records
- **May initiate:** Reads and reconciliation
- **May authorize:** Nothing
- **May execute:** Authorized external operations
- **Must produce as evidence:** Request, response, read-back
- **If unavailable:** Actions queue; outcomes stay unknown
- **Independent verification:** Simulator by a separate suite

### S10

- **May decide:** Whether an append is well formed
- **Must not decide:** Any business outcome
- **May own:** The ledger
- **May only reference:** All records
- **May initiate:** Chain verification
- **May authorize:** Nothing
- **May execute:** Appends
- **Must produce as evidence:** Chain checkpoints
- **If unavailable:** Consequential actions halt
- **Independent verification:** Independent verifier and external checkpoint

### S11

- **May decide:** Metric definitions
- **Must not decide:** Operational state
- **May own:** Projections
- **May only reference:** Events
- **May initiate:** Rebuilds and exports
- **May authorize:** Nothing
- **May execute:** Nothing
- **Must produce as evidence:** Metric lineage
- **If unavailable:** Operations unaffected
- **Independent verification:** Recomputation

### S12

- **May decide:** Tenant state and platform config
- **Must not decide:** Tenant business outcomes
- **May own:** Tenants, access, config
- **May only reference:** Telemetry
- **May initiate:** Suspension, provisioning
- **May authorize:** Platform access grants, never business actions
- **May execute:** Administrative operations
- **Must produce as evidence:** Administrative record
- **If unavailable:** Privileged writes denied; data plane uses last good config
- **Independent verification:** Privilege tests and access review

## Overlap check

Attempt state belongs to BC-11 alone (S9); workflow state to BC-10 (S8); case state to BC-05, which has no subsystem of its own in the twelve. **This is a defect in the Phase 0 subsystem list** (finding F2-06): case management is a core domain. It is treated as a thirteenth logical module, `case`, without renumbering S1 to S12.
