# Seven-Plane Architecture Specification

| Field | Value |
|---|---|
| Document ID | P2-D11 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | ADR-018 |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 11; directive §8. The seven planes are validated as a **logical** grouping, not as layers that may call only downward: verification results flow back to Case, so dependency rules are defined between modules (`04-system-architecture.md`).

## Planes

| ID | Plane | Responsibilities | Boundary and rules | Modules |
|---|---|---|---|---|
| P-01 | Experience | Web client: agent workspace, supervisor, tenant and platform administration, customer surfaces | Client untrusted; session cookie bound to one tenant; no authority in the client; hidden controls are not controls; uncertainty shown as its own state; WCAG 2.2 AA; approval screen shows the exact values to be bound | web |
| P-02 | Interaction | S1: channels, intake, normalization, correlation, webhooks, lifecycle | All inbound content untrusted; persist before acknowledging; per-channel failure: email and webhook redeliver or are polled, chat shows send failure | interaction |
| P-03 | Intelligence | S2 to S6: context, signals, knowledge, gateway, recommendations, agents | Outputs untrusted; retrieval filtered by tenant and permission; no dependency path to execution; degrade to humans | customer, knowledge, ai-runtime, resolution |
| P-04 | Decision Authority | S7: policy, eligibility, risk, authorization, approval | Deterministic code only; versioned policy; fail closed; independent of intelligence code | decision |
| P-05 | Execution | S8, S9: workflows, action requests, gateway, retries, compensation, verification, reconciliation | Workflow state and effect state are separate owners; only the gateway has write capability | workflow, execution, integration |
| P-06 | Data and Evidence | Domain-owned persistence, ledger, projections, S10, S11 | Not a shared data-access layer: each context owns its schema; ledger insert-only | evidence, insight |
| P-07 | Platform Control | S12: tenants, identity, config, entitlements, governance, security administration | Privileged; platform scope never implies tenant business scope | tenancy, access, governance |

## Interaction contracts

### PI-01 Experience to Interaction and Case

- **Purpose:** User commands and messages
- **Initiating authority:** Signed-in user
- **Receiving authority:** Interaction, Case
- **Data exchanged:** Commands, messages
- **Trust level:** Untrusted client
- **Authentication:** Session
- **Authorization:** Role permission per route
- **Mechanism:** HTTPS REST (IF-01)
- **Failure behavior:** Reject; client retries with idempotency key
- **Observability:** Request trace
- **Evidence:** Command actor recorded

### PI-02 Interaction to Intelligence

- **Purpose:** Offer an interaction for analysis
- **Initiating authority:** Interaction
- **Receiving authority:** Resolution Intelligence
- **Data exchanged:** Message reference
- **Trust level:** Content untrusted
- **Authentication:** Workload
- **Authorization:** Tenant from event
- **Mechanism:** Outbox event
- **Failure behavior:** Queue; case remains visible to humans
- **Observability:** Consumer lag
- **Evidence:** Analysis record

### PI-03 Intelligence to Decision Authority

- **Purpose:** Submit a proposal
- **Initiating authority:** Resolution Intelligence or agent
- **Receiving authority:** Decision Authority
- **Data exchanged:** Proposed action, parameters, sources
- **Trust level:** Untrusted
- **Authentication:** Workload
- **Authorization:** Proposer permission; no grant implied
- **Mechanism:** Typed interface (IF-06)
- **Failure behavior:** Discard; human handles
- **Observability:** Proposal outcomes
- **Evidence:** Recommendation and decision

### PI-04 Decision Authority to Execution

- **Purpose:** Grant one action
- **Initiating authority:** Decision Authority
- **Receiving authority:** Execution
- **Data exchanged:** Authorized action
- **Trust level:** Trusted, re-verified
- **Authentication:** Workload
- **Authorization:** Gateway re-checks binding, expiry, stop, tenant state
- **Mechanism:** Stored record plus event (IF-07)
- **Failure behavior:** No record, no dispatch
- **Observability:** Authorization age
- **Evidence:** Authorization entry

### PI-05 Execution to external systems

- **Purpose:** Perform and observe
- **Initiating authority:** Execution
- **Receiving authority:** Provider
- **Data exchanged:** Request with idempotency key
- **Trust level:** External untrusted
- **Authentication:** Per-tenant credential
- **Authorization:** Provider scopes
- **Mechanism:** Connector port (IF-08)
- **Failure behavior:** Unknown, then reconcile
- **Observability:** Latency, errors, unknowns
- **Evidence:** Attempt and verification

### PI-06 All consequential modules to Evidence

- **Purpose:** Record what happened
- **Initiating authority:** Any authoritative module
- **Receiving authority:** Evidence
- **Data exchanged:** Entries
- **Trust level:** Trusted writers only
- **Authentication:** Process identity
- **Authorization:** Insert-only
- **Mechanism:** Append port in the same transaction (IF-09)
- **Failure behavior:** Abort the state change
- **Observability:** Append failures
- **Evidence:** The entry

### PI-07 Platform Control to all

- **Purpose:** Tenant state, access, config, stops
- **Initiating authority:** Platform Control
- **Receiving authority:** All modules
- **Data exchanged:** Context and versions
- **Trust level:** Privileged
- **Authentication:** Process identity
- **Authorization:** Read-only consumption
- **Mechanism:** Typed query and events
- **Failure behavior:** Deny if unknown
- **Observability:** Config version in traces
- **Evidence:** Config change records

### PI-08 Data and Evidence to Experience

- **Purpose:** Reports and audit
- **Initiating authority:** Signed-in user
- **Receiving authority:** Insight, Evidence
- **Data exchanged:** Tenant-scoped views
- **Trust level:** Permission checked
- **Authentication:** Session
- **Authorization:** Report and audit permissions
- **Mechanism:** REST (IF-14)
- **Failure behavior:** Show unavailable, never fabricate
- **Observability:** Query latency
- **Evidence:** Access to evidence recorded

### PI-09 Execution to Case

- **Purpose:** Report action outcome
- **Initiating authority:** Execution
- **Receiving authority:** Case
- **Data exchanged:** Attempt state
- **Trust level:** Trusted
- **Authentication:** Workload
- **Authorization:** Case transition rules
- **Mechanism:** Event action.state_changed
- **Failure behavior:** Case stays waiting; alert on age
- **Observability:** Lag
- **Evidence:** State history

### PI-10 Intelligence to Interaction

- **Purpose:** Draft a reply
- **Initiating authority:** Resolution Intelligence
- **Receiving authority:** Case then Interaction
- **Data exchanged:** Draft text and sources
- **Trust level:** Untrusted
- **Authentication:** Workload
- **Authorization:** Approved template or human approval before send
- **Mechanism:** Draft stored on case
- **Failure behavior:** No send
- **Observability:** Draft edit rate
- **Evidence:** Sent content and approver
