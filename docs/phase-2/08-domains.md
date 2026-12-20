# Domain Engineering

| Field | Value |
|---|---|
| Document ID | P2-D17, D18, D20 to D25 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | ADR-016 |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverables 17, 18, 20 to 25; directive §7. Basis: business capability, authority, language, state and consistency. No folders or tables exist to derive from.

## 1. Discovery (17): candidate evaluation

| Candidate | Outcome | Context | Reason |
|---|---|---|---|
| 1 Tenant and Organization Management | Adopt, with 22 | BC-01 | One lifecycle governs both |
| 2 Identity and Access Management | Adopt | BC-02 | Generic; buy the authentication, own the permissions |
| 3 Customer Identity and Context | Adopt, with customer intelligence | BC-04 | Signals have no separate authority |
| 4 Customer Interaction Management | Adopt, with 18 | BC-03 | Channels are adapters, not a domain |
| 5 Conversation Understanding | Merge | BC-08 | No authoritative state of its own |
| 6 Knowledge Management | Adopt | BC-06 | Own publication lifecycle |
| 7 AI Model Governance | Adopt | BC-07 | One control point for data leaving the platform |
| 8 Agent Orchestration | Merge | BC-08 | A separate agent context would invite a second authority |
| 9 Decision Intelligence | Merge, renamed | BC-08 | It proposes and decides nothing; the old name misleads |
| 10 Policy Management | Merge with 11 | BC-09 | Limits, policy and authorization must commit together |
| 11 Authorization and Approval | Merge with 10 | BC-09 | Same consistency boundary |
| 12 Workflow Orchestration | Adopt | BC-10 | Process state differs from effect state |
| 13 Action Execution | Adopt, with verification | BC-11 | Separate module for the verifier inside it |
| 14 External Integration Management | Adopt | BC-12 | Anti-corruption boundary |
| 15 Execution Evidence and Audit | Adopt | BC-13 | Distinct authority over history |
| 16 Support and Case Management | Adopt, with 17 | BC-05 | Human work is work on cases |
| 17 Human Operations | Merge | BC-05 | Queues are case state |
| 18 Omnichannel Management | Merge | BC-03 | Same data and lifecycle |
| 19 Analytics and Outcome Intelligence | Adopt | BC-14 | Derived only |
| 20 Enterprise Governance | Adopt | BC-15 | Retention, holds and configuration need an owner |
| 21 Reliability and Platform Operations | Reject as a context | Platform capability | No business language or aggregates |
| 22 Subscription and Entitlement Management | Merge | BC-01 | Split out if billing grows its own rules |

## 2. Classification (18)

| Class | Contexts |
|---|---|
| Core | BC-04 Customer, BC-05 Case, BC-08 Resolution Intelligence, BC-09 Decision Authority, BC-11 Execution and Verification, BC-13 Evidence and Audit |
| Supporting | BC-03 Interaction, BC-06 Knowledge, BC-07 AI Runtime, BC-10 Workflow, BC-12 Integration, BC-14 Insight |
| Generic | BC-01 Tenancy and Entitlement, BC-02 Identity and Access, BC-15 Governance and Operations |

**Differentiation:** turning an interaction into a verified, authorized, evidenced outcome: BC-04, BC-05, BC-08, BC-09, BC-11, BC-13. Authentication, storage, queues, models and telemetry are commodity. **Platform capabilities:** data access, outbox, telemetry, secrets. **Operational:** reliability. **External responsibility:** orders, payments, shipments, helpdesk threads, identity assertions, model inference.

## 3. Domain map (20) and context map (21)

```mermaid
flowchart LR
  BC03[Interaction] --> BC05[Case]
  BC04[Customer] --> BC05
  BC06[Knowledge] --> BC08[Resolution Intelligence]
  BC07[AI Runtime] --> BC08
  BC04 --> BC08
  BC08 -->|untrusted proposal| BC09[Decision Authority]
  BC05 --> BC09
  BC09 -->|authorized action| BC11[Execution and Verification]
  BC10[Workflow] --> BC09
  BC10 --> BC11
  BC12[Integration] --> BC11
  BC12 --> BC04
  BC11 --> BC05
  BC09 --> BC13[Evidence]
  BC11 --> BC13
  BC13 --> BC14[Insight]
```

BC-01, BC-02 and BC-15 supply identity, tenant state and configuration to every context and are omitted for readability.

| Upstream | Downstream | Relationship | Contract |
|---|---|---|---|
| BC-01, BC-02 | All | Upstream; open host service | Stable published interface |
| BC-03 | BC-05, BC-08 | Upstream supplier | Published events |
| BC-04 | BC-05, BC-08, BC-09 | Customer and supplier | Query port IF-12 |
| BC-12 external providers | BC-04, BC-09, BC-11 | Anti-corruption layer | Adapters map provider models |
| BC-07 providers | BC-08 | Anti-corruption layer | Typed schemas |
| BC-08 | BC-09 | Conformist is forbidden: BC-09 defines the proposal contract | IF-06, owned by the consumer |
| BC-09 | BC-11 | Customer and supplier | IF-07, owned by BC-09 |
| BC-05 | Helpdesk | Anti-corruption layer | Ticket status never overwrites case state |
| BC-13 | All | Published language | IF-09 and event envelope |

**Shared kernel:** limited to identifiers (tenant, correlation, resource), money, time and the event envelope. It holds no business entity and no rule. Changes need review by every consumer.

## 4. Ubiquitous language (22)

| Term | Meaning in its context | Must not be confused with |
|---|---|---|
| Case | BC-05: the customer issue MilesResolve must resolve | Helpdesk ticket: the vendor's thread and status |
| Customer | BC-04: the tenant's end customer | BC-01 tenant is our customer; never call a tenant a customer |
| Identity | BC-02: who is acting | BC-04: which end customer this is |
| Decision | BC-09: a deterministic, recorded result | Never an AI output, which is a recommendation |
| Recommendation | BC-08: an untrusted proposal | BC-09 treats it only as input |
| Authorization | BC-09: a parameter-bound grant for one action | BC-02 permission: what a role may attempt |
| Approval | BC-09: a named person's consent to exact values | A helpdesk or chat confirmation is not one |
| Acknowledged | BC-11: the provider accepted a request | Not completion |
| Verified | BC-11: the rule's evidence was read | Not the same as resolved |
| Resolved | BC-05: the resolution contract is met | Not the same as closed |
| Action | BC-09 and BC-11: an operation with effect | Workflow step: may have no effect |
| Event | A fact published by its owning context | Provider webhook: an external claim, mapped before use |
| Policy | BC-09: versioned business rule | BC-02 access rule; BC-15 platform setting |
| Evidence | BC-13: the recorded chain | Application logs are not evidence |

## 5. Domain ownership (23)

| Context | Name | Scope | Authoritative data | Accountability |
|---|---|---|---|---|
| BC-01 | Tenancy and Entitlement | Tenant lifecycle, plans, limits of use, usage metering | Tenants, organizations, subscriptions, entitlements, usage | Module owner unassigned |
| BC-02 | Identity and Access | Users, service identities, roles, permissions, exceptional access grants | Users, memberships, roles, grants | Module owner unassigned |
| BC-03 | Interaction | Channel adapters, ingestion, dedup, conversation correlation, outbound send | Raw interactions, messages, channel metadata | Module owner unassigned |
| BC-04 | Customer | Identity links, verification level, context snapshots, derived signals | Customers, identifier links, snapshots, signals | Module owner unassigned |
| BC-05 | Case | Case lifecycle, resolution contract, queues, escalation, human operations, outcome statements | Cases, contracts, assignments | Module owner unassigned |
| BC-06 | Knowledge | Source registry, ingestion, versions, publication, retrieval index | Documents, versions, chunks, embeddings | Module owner unassigned |
| BC-07 | AI Runtime | Gateway, provider adapters, model registry, prompt versions, schemas, budgets, evaluation | Registry, prompts, invocation records, evaluations | Module owner unassigned |
| BC-08 | Resolution Intelligence | Intent and entity extraction, recommendation, read-only agent orchestration, tool registry | Extractions, recommendations, agent runs | Module owner unassigned |
| BC-09 | Decision Authority | Policies and versions, evaluation, risk class, limits, authorization, approval, stop switches | Policies, decisions, approvals, authorizations, limit reservations, stops | Module owner unassigned |
| BC-10 | Workflow | Instances, steps, timers, waits, retries, compensation requests | Workflow state and history | Module owner unassigned |
| BC-11 | Execution and Verification | Business intent, attempts, gateway, verification reads, reconciliation | Intents, attempts, verifications | Module owner unassigned |
| BC-12 | Integration | Connections, adapters, anti-corruption mapping, webhooks from business systems, read access | Connection config, credential references, observations | Module owner unassigned |
| BC-13 | Evidence and Audit | Ledger, chain verification, audit queries, subject keys, checkpoints | Evidence and audit records | Module owner unassigned |
| BC-14 | Insight | Metric definitions, projections, reports, exports | Projections and definitions | Module owner unassigned |
| BC-15 | Governance and Operations | Config versions, retention, legal hold, erasure requests, incidents | Config, retention, holds, privacy requests, incidents | Module owner unassigned |

## 6. Invariant ownership (24)

| Invariant | Accountable context |
|---|---|
| INV-001 | BC-02 for authority; every context enforces |
| INV-002 | BC-02 |
| INV-003 | BC-09 |
| INV-004 | BC-09 |
| INV-005 | BC-09 |
| INV-006 | BC-10 |
| INV-007 | BC-11 |
| INV-008 | BC-11 |
| INV-009 | BC-11 |
| INV-010 | BC-13 |
| INV-011 | BC-13 |
| INV-012 | Each owning context |
| INV-013 | BC-04 |
| INV-014 | BC-06 |
| INV-015 | BC-07 and BC-08 |
| INV-016 | BC-13 for evidence halt; BC-11 enforces |
| INV-017 | BC-09 |
| INV-018 | BC-09 |
| INV-019 | BC-01 |
| INV-020 | BC-05 |

## 7. Anti-corruption layers (25)

| External model | Translation | Rule |
|---|---|---|
| Commerce | Order, fulfillment, refund as ExternalObservation with source and time | Never persisted as our order entity |
| Helpdesk | Ticket thread mapped to conversation; status kept separately | Case state never set by vendor status |
| Payment | Money as integer minor units and currency | Provider status codes mapped to attempt states |
| Email and chat | Normalized interaction envelope | Provider identifiers kept for dedup only |
| Model providers | Typed request and validated result | Provider formats stop at BC-07 |
| Identity provider | Subject and assurance level | Provider groups never become permissions without mapping |
