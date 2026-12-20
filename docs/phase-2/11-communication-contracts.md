# Communication, Interface, Event, Versioning and Integration Architecture

| Field | Value |
|---|---|
| Document ID | P2-D29 to D33 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | ADR-004, ADR-011, ADR-021, ADR-026 |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverables 29 to 33; directive §12 and §16. All contracts are **PROPOSED and undefined at field level** until their phase.

## 1. Communication architecture (29)

| Style | Used for | Not used for |
|---|---|---|
| In-process typed interface | Queries and commands between modules in one process | Skipping the owning module |
| Database transaction with append and outbox ports | State change plus evidence plus event | External calls |
| Outbox events | Informing other contexts | Commands that need an immediate answer |
| REST | Clients and administration | Module-to-module calls |
| Webhooks | Provider events inbound | Trusting the payload as state |
| Scheduled jobs | Polling, reconciliation, expiry, verification of chains | Hidden business decisions |
| Durable workflow | Waits and multi-step operations | Authorization |
| Streaming | Not justified | |

**Synchronous rules:** allowed where the caller needs the answer to continue and no network is crossed, or to a client. No chain of more than one external call in a request. No external call inside a database transaction.

**Asynchronous rules:** transactional outbox and consumer inbox; at-least-once; ordering only per aggregate key; poison events parked after bounded attempts; redrive is safe because consumers are idempotent. Exactly-once delivery is not promised.

## 2. Interface and contract catalogue (30)

### IF-01 Workspace and admin REST API

- **Producer:** API process
- **Consumer:** Web client
- **Contract:** OpenAPI, problem-details errors, cursor pagination
- **Authentication:** User session via OIDC; CSRF protection
- **Authorization:** Permission declared per route
- **Tenant context:** From session membership
- **Correlation:** Request ID and correlation ID
- **Idempotency:** Idempotency-Key on every mutation
- **Ordering:** None assumed
- **Timeout:** Server deadline per route
- **Retry:** Client retries safe methods and keyed mutations only
- **Backpressure:** 429 per tenant and user
- **Dead letter:** Not applicable
- **Replay:** Not applicable
- **Versioning:** Path major version; additive within it
- **Observability:** Route latency and errors
- **Security:** Input validation, rate limits, no CORS wildcard
- **Failure semantics:** Typed error; no partial success without a resource state

### IF-02 Inbound webhooks and email

- **Producer:** Provider
- **Consumer:** Intake
- **Contract:** Provider schema mapped to interaction envelope
- **Authentication:** Signature over raw body or signed source
- **Authorization:** Connection must be active
- **Tenant context:** From the connection bound to the endpoint
- **Correlation:** Correlation assigned at receipt
- **Idempotency:** Unique tenant, source, message ID
- **Ordering:** Not guaranteed
- **Timeout:** Respond fast after durable write
- **Retry:** Provider redelivers
- **Backpressure:** Reject with 429 or 503
- **Dead letter:** Unparseable stored for review
- **Replay:** Dedup makes redelivery safe
- **Versioning:** Adapter per provider version
- **Observability:** Lag, rejects, signature failures
- **Security:** Replay window, size limit, redaction
- **Failure semantics:** Not stored means not acknowledged

### IF-03 Event envelope (outbox)

- **Producer:** Owning context
- **Consumer:** Subscribed contexts
- **Contract:** JSON Schema per type and version
- **Authentication:** Same process identity
- **Authorization:** Subscriber declared in registry
- **Tenant context:** tenant_id mandatory in envelope
- **Correlation:** correlation_id and causation_id
- **Idempotency:** Consumer inbox on event ID
- **Ordering:** Per aggregate only
- **Timeout:** Lease with expiry
- **Retry:** Exponential backoff, bounded attempts
- **Backpressure:** Poll batch size and per-tenant fairness
- **Dead letter:** Parked after bounded attempts, alerted, redrivable
- **Replay:** Redrive by ID; consumers idempotent
- **Versioning:** Additive in version; breaking needs new version with dual publish
- **Observability:** Outbox lag and parked count
- **Security:** Payload holds references, not personal data
- **Failure semantics:** At least once; never exactly once

### IF-04 Model invocation

- **Producer:** Intelligence modules
- **Consumer:** AI Runtime
- **Contract:** Typed request and output JSON Schema
- **Authentication:** Process identity
- **Authorization:** Registered use case
- **Tenant context:** Tenant and case in request
- **Correlation:** Trace ID
- **Idempotency:** Invocation ID
- **Ordering:** None
- **Timeout:** Per use case deadline
- **Retry:** One retry for transient errors; no retry on schema failure without new attempt record
- **Backpressure:** Per-tenant concurrency and budget
- **Dead letter:** Not queued
- **Replay:** Never replayed for effect; safe to recompute
- **Versioning:** Schema and prompt versions
- **Observability:** Latency, tokens, cost, failures
- **Security:** Redaction before egress
- **Failure semantics:** Typed failure; caller escalates

### IF-05 Agent tool contract

- **Producer:** Tool registry
- **Consumer:** Agent runner
- **Contract:** Tool schema: name, arguments, result
- **Authentication:** Acting principal carried
- **Authorization:** Tool allowed for use case and principal
- **Tenant context:** Bound by runner, never a tool argument
- **Correlation:** Agent run ID
- **Idempotency:** Read-only tools are repeatable
- **Ordering:** Sequential within a run
- **Timeout:** Per tool deadline
- **Retry:** Bounded per run
- **Backpressure:** Step and cost cap
- **Dead letter:** Failed run recorded
- **Replay:** Not replayed
- **Versioning:** Tool versions registered
- **Observability:** Calls and refusals
- **Security:** Argument validation, no credentials exposed
- **Failure semantics:** Refused or failed call ends the step

### IF-06 Proposal to Decision Authority

- **Producer:** Resolution Intelligence or agent workspace
- **Consumer:** Decision Authority
- **Contract:** Proposed action schema owned by consumer
- **Authentication:** Process identity or user session
- **Authorization:** Proposer may request this action type
- **Tenant context:** From case, checked
- **Correlation:** Case and recommendation ID
- **Idempotency:** Proposal ID
- **Ordering:** None
- **Timeout:** Synchronous, short
- **Retry:** Caller may resubmit same proposal ID
- **Backpressure:** Rate limit per tenant
- **Dead letter:** Not applicable
- **Replay:** Re-evaluation creates a new decision
- **Versioning:** Versioned schema
- **Observability:** Outcomes by reason
- **Security:** Parameters treated as claims
- **Failure semantics:** Deny with reasons

### IF-07 Authorized action

- **Producer:** Decision Authority
- **Consumer:** Execution
- **Contract:** Record: actor, tenant, action, resource, parameter hash, policy version, limits, approval, expiry
- **Authentication:** Database record written only by Decision Authority
- **Authorization:** Re-checked at claim with stop and tenant state
- **Tenant context:** Record tenant must equal connection tenant
- **Correlation:** Case, intent, authorization IDs
- **Idempotency:** One open intent per resource and action type
- **Ordering:** Claim is exclusive
- **Timeout:** Expiry
- **Retry:** Not retried after expiry; re-evaluate
- **Backpressure:** Stops and per-connector limits
- **Dead letter:** Expired or refused recorded
- **Replay:** Never replayed into a second effect
- **Versioning:** Record schema version
- **Observability:** Claims, refusals, age
- **Security:** Single-use, tamper evident in ledger
- **Failure semantics:** Invalid record is refused and alerted

### IF-08 Connector port

- **Producer:** Execution and Integration
- **Consumer:** Provider adapters
- **Contract:** Operations: read, execute, verify, find-by-reference
- **Authentication:** Per-tenant credential from secret store
- **Authorization:** Declared operations and provider scopes
- **Tenant context:** Credential resolved by tenant
- **Correlation:** Our reference sent when provider allows
- **Idempotency:** Business intent key, also sent to provider where supported
- **Ordering:** Per intent serialized
- **Timeout:** Deadline shorter than lease
- **Retry:** Only after read shows no effect, or provider key guarantees it
- **Backpressure:** Per-connector concurrency and breaker
- **Dead letter:** Attempt stays unknown and goes to reconciliation
- **Replay:** Read is replayable; execute is not
- **Versioning:** Adapter pins provider API version
- **Observability:** Latency, error class, quota
- **Security:** Egress allow-list, secret redaction
- **Failure semantics:** Timeout means unknown

### IF-09 Evidence append port

- **Producer:** Authoritative modules
- **Consumer:** Evidence
- **Contract:** Typed entry per record type
- **Authentication:** Process identity with insert-only role
- **Authorization:** Writer may append its own record types
- **Tenant context:** Entry tenant equals transaction tenant
- **Correlation:** All related IDs
- **Idempotency:** Entry idempotency key per state change
- **Ordering:** Total order per tenant chain
- **Timeout:** Caller transaction deadline
- **Retry:** Whole transaction retried
- **Backpressure:** Chain lock is the limit
- **Dead letter:** Not applicable
- **Replay:** Chain re-verified, never replayed
- **Versioning:** Entry schema version
- **Observability:** Append latency and failures
- **Security:** No update or delete privilege
- **Failure semantics:** Failure aborts the state change

### IF-10 Workflow and resolution contract

- **Producer:** Case and Decision Authority
- **Consumer:** Workflow
- **Contract:** Contract version: objective, evidence, criteria
- **Authentication:** Process identity
- **Authorization:** Only the owning case starts its workflow
- **Tenant context:** Tenant on instance
- **Correlation:** Case and instance IDs
- **Idempotency:** Start keyed on case and operation
- **Ordering:** Per instance
- **Timeout:** Step timers
- **Retry:** Per step policy; effects only via IF-07
- **Backpressure:** Worker concurrency
- **Dead letter:** needs_human queue
- **Replay:** History replay only if engine requires determinism
- **Versioning:** Instance pins definition version
- **Observability:** Stuck and age alerts
- **Security:** References only
- **Failure semantics:** Instance waits; never skips verification

### IF-11 Stop and limit check

- **Producer:** Decision Authority
- **Consumer:** Execution
- **Contract:** Typed query and reservation
- **Authentication:** Process identity
- **Authorization:** Read and reserve only
- **Tenant context:** Tenant and scope
- **Correlation:** Authorization ID
- **Idempotency:** Reservation keyed on authorization
- **Ordering:** Serialized per limit row
- **Timeout:** Short lock timeout
- **Retry:** Retry transaction on serialization failure
- **Backpressure:** Lock contention
- **Dead letter:** Not applicable
- **Replay:** Not applicable
- **Versioning:** Interface version
- **Observability:** Denials and contention
- **Security:** Same database transaction as claim
- **Failure semantics:** Unavailable means do not dispatch

### IF-12 Customer context query

- **Producer:** Customer
- **Consumer:** Case, Resolution, Decision facts
- **Contract:** Typed result with source and time per field
- **Authentication:** User or workload
- **Authorization:** Field-level permission
- **Tenant context:** Explicit parameter from session
- **Correlation:** Case ID
- **Idempotency:** Read only
- **Ordering:** None
- **Timeout:** Deadline with partial labelled result
- **Retry:** Safe
- **Backpressure:** Cache with tenant key and age
- **Dead letter:** Not applicable
- **Replay:** Not applicable
- **Versioning:** Additive
- **Observability:** Latency, staleness
- **Security:** Minimization
- **Failure semantics:** Missing is reported as unknown

### IF-13 Knowledge retrieval

- **Producer:** Knowledge
- **Consumer:** Resolution and workspace
- **Contract:** Passages with source, version, access basis
- **Authentication:** User or workload
- **Authorization:** Access rule in query
- **Tenant context:** Tenant filter inside query
- **Correlation:** Case ID
- **Idempotency:** Read only
- **Ordering:** Ranked
- **Timeout:** Deadline
- **Retry:** Safe
- **Backpressure:** Per-tenant rate
- **Dead letter:** Not applicable
- **Replay:** Not applicable
- **Versioning:** Additive
- **Observability:** Recall, latency, empty rate
- **Security:** No unpublished or foreign passage
- **Failure semantics:** Empty result, never ungrounded fallback

### IF-14 Reporting, audit and export API

- **Producer:** Insight and Evidence
- **Consumer:** Users and auditors
- **Contract:** OpenAPI; export jobs
- **Authentication:** Session; auditor grant
- **Authorization:** Report, audit and export permissions
- **Tenant context:** From membership or grant
- **Correlation:** Request ID
- **Idempotency:** Export keyed on request
- **Ordering:** None
- **Timeout:** Job deadline
- **Retry:** Job restart
- **Backpressure:** One export per user at a time
- **Dead letter:** Failed job reported
- **Replay:** Regenerable
- **Versioning:** API version
- **Observability:** Exports recorded
- **Security:** Signed, expiring download
- **Failure semantics:** Fails visibly

### IF-15 Administration API

- **Producer:** Platform Control
- **Consumer:** Tenant and platform admins
- **Contract:** OpenAPI, separate route group
- **Authentication:** Multi-factor session
- **Authorization:** Admin role; dual control for risk-raising changes
- **Tenant context:** Tenant admin fixed to own tenant
- **Correlation:** Request ID
- **Idempotency:** Idempotency-Key
- **Ordering:** None
- **Timeout:** Route deadline
- **Retry:** Keyed only
- **Backpressure:** Rate limit
- **Dead letter:** Not applicable
- **Replay:** Not applicable
- **Versioning:** API version
- **Observability:** All actions recorded
- **Security:** No tenant business data
- **Failure semantics:** Change applies fully or not at all

### IF-16 Outbox dispatch read

- **Producer:** Database
- **Consumer:** Dispatcher
- **Contract:** Claim of event ID and tenant only
- **Authentication:** Dedicated database role
- **Authorization:** May read envelope columns across tenants, nothing else
- **Tenant context:** Sets tenant before handling
- **Correlation:** Event ID
- **Idempotency:** Lease and inbox
- **Ordering:** Per aggregate
- **Timeout:** Lease expiry
- **Retry:** Re-claim after expiry
- **Backpressure:** Batch and fairness
- **Dead letter:** Parked state
- **Replay:** By redrive
- **Versioning:** Internal
- **Observability:** Lag per tenant
- **Security:** Role has no business-table access
- **Failure semantics:** Unclaimed stays pending

### IF-17 Identity provider federation

- **Producer:** Identity provider
- **Consumer:** Identity and Access
- **Contract:** OIDC or SAML assertions
- **Authentication:** Signature, issuer, audience, nonce
- **Authorization:** Assertion grants no permission by itself
- **Tenant context:** Membership chooses tenant
- **Correlation:** Session ID
- **Idempotency:** Assertion replay refused
- **Ordering:** None
- **Timeout:** Deadline
- **Retry:** User retries
- **Backpressure:** Provider limits
- **Dead letter:** Not applicable
- **Replay:** Refused
- **Versioning:** Protocol version
- **Observability:** Failures
- **Security:** Verify every claim used
- **Failure semantics:** No sign-in, existing sessions until expiry

### IF-18 Model provider adapter

- **Producer:** AI Runtime
- **Consumer:** Model providers
- **Contract:** Provider API behind typed adapter
- **Authentication:** Platform API key in secret store
- **Authorization:** Approved models only
- **Tenant context:** No tenant identifiers sent unless required
- **Correlation:** Provider request ID kept
- **Idempotency:** Not relied on
- **Ordering:** None
- **Timeout:** Deadline and cancel
- **Retry:** As IF-04
- **Backpressure:** Quota and breaker
- **Dead letter:** Not applicable
- **Replay:** Not replayed
- **Versioning:** Model version pinned
- **Observability:** Errors, cost
- **Security:** Data terms reviewed before use
- **Failure semantics:** Typed failure

## 3. Events and messaging (31)

| Event (version 1) | Owner | Consumers | Ordering key |
|---|---|---|---|
| interaction.received | BC-03 | BC-04, BC-05, BC-08 | conversation |
| message.delivery_changed | BC-03 | BC-05 | message |
| customer.resolved | BC-04 | BC-05, BC-08 | interaction |
| customer.link_changed | BC-04 | BC-05, BC-14 | customer |
| case.opened | BC-05 | BC-14 | case |
| case.state_changed | BC-05 | BC-14 | case |
| case.reply_requested | BC-05 | BC-03 | case |
| knowledge.published | BC-06 | BC-08 | document |
| knowledge.withdrawn | BC-06 | BC-08, BC-05 | document |
| model.invoked | BC-07 | BC-01, BC-14 | invocation |
| recommendation.proposed | BC-08 | BC-05 | case |
| decision.made | BC-09 | BC-05, BC-14 | case |
| approval.recorded | BC-09 | BC-10, BC-05 | authorization |
| action.authorized | BC-09 | BC-10, BC-11 | intent |
| stop.changed | BC-09 | BC-10, BC-11 | scope |
| workflow.state_changed | BC-10 | BC-05 | instance |
| action.state_changed | BC-11 | BC-05, BC-10, BC-14 | intent |
| provider.event_observed | BC-12 | BC-11, BC-04 | external reference |
| tenant.state_changed | BC-01 | All | tenant |
| usage.recorded | BC-01 | BC-14 | tenant |
| access.granted | BC-02 | BC-14 | membership |
| access.revoked | BC-02 | BC-09, BC-10 | membership |
| config.published | BC-15 | All | config key |
| privacy.erasure_requested | BC-15 | BC-03, BC-04, BC-06, BC-07, BC-13 | data subject |
| evidence.checkpointed | BC-13 | BC-15 | tenant |

Only the owner publishes a type. Consumers change only their own state.

## 4. Schema and contract versioning (32)

| Contract | Source of truth | Check in CI |
|---|---|---|
| REST | OpenAPI generated from typed definitions; client generated from it | Breaking-change diff |
| Events | JSON Schema per type and version | Compatibility check against the previous version |
| Internal interfaces | TypeScript types exported by the owning module | Compiler and dependency rules |
| Model outputs | JSON Schema with the prompt version | Schema tests |
| Database | Reviewed migrations | Migration test; no edit of an applied migration |
| External providers | Adapter with pinned API version | Contract tests and simulator |

Breaking means removing or renaming a field, adding a required input, narrowing a value set or changing meaning. It needs a new version, both versions served for a stated window, a migration note and owner approval. Deprecation is announced with a removal date. No second schema technology is introduced without an ADR.

## 5. Integration boundary (33)

External systems reach us only through IF-02 and IF-08. Adapters translate to our terms (`08-domains.md` §7) and never write another context's tables. Read access may run in the API process with read-only credentials; write credentials load only in the worker. **If a provider cannot separate read and write permissions** (unverified for the candidate commerce platform), reads must go through the worker too.
