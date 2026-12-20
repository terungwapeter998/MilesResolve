# System Architecture

Deliverables 17–23. Status: **PROPOSED**. Nothing here is implemented.

## 1. Architecture description

One **modular monolith** (ADR-001), hexagonal inside each module, one PostgreSQL database, a separate worker process from the same codebase, and a separately built web client. Modules call each other only through published application interfaces or events. No module reads another module's tables.

```text
web client ─▶ API process ─┬─ interaction ─ context ─ knowledge ─ ai-gateway      (Intelligence)
                           ├─ decision ─ policy-authz                             (Decision Authority)
                           ├─ workflow ─ execution-gateway ─ connectors           (Execution)
                           ├─ ledger ─ analytics                                  (Data and Evidence)
                           └─ tenancy ─ identity ─ config ─ governance            (Platform Control)
worker process: same modules; consumes the outbox and runs workflows
PostgreSQL: one schema per module, row-level security on every tenant table
```

**The one critical boundary.** Only `execution-gateway` holds credential access for external writes, and it accepts only an *authorized action*: a record created by `policy-authz` that names tenant, actor, action, resource, parameter hash, policy version, limits, approval reference and expiry. The intelligence modules have no dependency path to the gateway. An architecture test enforces this.

## 2. Architecture planes

| Plane | Modules | Trust boundary | On failure |
|-------|---------|----------------|------------|
| Experience | web client, customer surfaces | Client is untrusted | Server state is unaffected |
| Interaction | interaction | All inbound content untrusted | Persist first, process later |
| Intelligence | context, knowledge, ai-gateway, decision | Model output and documents untrusted | Degrade to human handling |
| Decision Authority | policy-authz | Trusted, deterministic | Deny |
| Execution | workflow, execution-gateway, connectors | External systems untrusted | Unknown state, then reconcile |
| Data and Evidence | ledger, analytics, stores | Append-only writes | Consequential action halts if evidence cannot be written |
| Platform Control | tenancy, identity, config, governance | Privileged | Deny; emergency stop remains available |

Between planes: typed application interfaces for synchronous queries, outbox events for state changes. Direction of dependency: Experience → Interaction → Intelligence → Decision Authority → Execution → Data and Evidence. Platform Control is a dependency of all and depends on none of the business modules.

## 3. Twelve subsystems

Common to every subsystem unless stated: tenant context is mandatory on every call; logs, metrics and traces carry tenant and correlation IDs; verification includes the tenant-isolation suite.

### S1 Universal Interaction Gateway
- **Mission/scope:** receive, authenticate, deduplicate and normalize interactions. **Excludes:** intent analysis, replies.
- **Owns:** raw interaction, channel metadata. **Authority:** acceptance or rejection of input.
- **In/out:** webhooks, email, API → `interaction.received`. **Depends:** tenancy, identity.
- **Security:** signature and replay checks, size limits, rate limits. **Failure/recovery:** duplicate delivery deduplicated by provider message ID; poison messages to dead-letter; replay from stored raw input.
- **Observe:** ingest lag, rejects, DLQ depth. **Verify:** contract, replay, duplicate tests.

### S2 Customer Identity and Context
- **Mission/scope:** resolve who the customer is and assemble authorized context. **Excludes:** end-user login (platform identity).
- **Owns:** customer, identifier links, context snapshots with source and time. **Authority:** identity links.
- **In/out:** interaction, connector reads → resolved or **ambiguous** identity. **Depends:** S1, S9.
- **Security:** field-level minimization. **Failure:** ambiguity is preserved, never auto-merged; stale sources are labelled. Merges are reversible.
- **Observe:** ambiguity rate, freshness. **Verify:** false-merge tests.

### S3 Customer Intelligence / Customer Truth Layer
- **Mission/scope:** derived signals: intent history, sentiment, repeat contact, later prediction. **Excludes:** facts of record and decisions.
- **Owns:** derived signals only, each with provenance and confidence. **Authority:** none.
- **In/out:** events → signals. **Depends:** S2, S5.
- **Security:** purpose limitation. **Failure:** signals absent, processing continues. Rebuildable from events.
- **Observe:** signal age. **Verify:** provenance present; predictions labelled as predictions.

### S4 Knowledge Intelligence
- **Mission/scope:** register, ingest, version, index and retrieve tenant knowledge. **Excludes:** granting permission of any kind.
- **Owns:** documents, versions, chunks, embeddings. **Authority:** publication state.
- **In/out:** sources → passages with citations. **Depends:** S5, S12.
- **Security:** tenant and document ACL applied **before** ranking; content treated as data; poisoning checks. **Failure:** no grounding means say so or escalate. Re-index from source; deletion removes chunks.
- **Observe:** freshness, empty-result rate. **Verify:** retrieval evaluation, cross-tenant retrieval tests.

### S5 AI Model Gateway
- **Mission/scope:** the only route to model providers. **Excludes:** business logic, tool execution.
- **Owns:** model registry, prompt versions, usage records. **Authority:** which model versions are allowed.
- **In/out:** structured request → schema-validated output or typed failure. **Depends:** providers, S12.
- **Security:** redaction, data-handling rules per provider, no business credentials. **Failure:** timeout, bounded fallback, budget cap; then human handling.
- **Observe:** latency, cost, validation failures. **Verify:** fault and schema tests, evaluation gates.

### S6 Decision Intelligence
- **Mission/scope:** turn context into a structured **recommendation** and proposed action. **Excludes:** deciding or executing.
- **Owns:** recommendations with inputs and model versions. **Authority:** none.
- **In/out:** S2, S4, S5 → `recommendation.proposed`.
- **Security:** bounded tools, read-only. **Failure:** invalid output is discarded and escalated.
- **Observe:** acceptance and override rates. **Verify:** evaluation and red-team suites.

### S7 Deterministic Policy and Authorization
- **Mission/scope:** evaluate versioned rules, decide permit, deny or require approval, record approvals, issue authorized actions. **Excludes:** model calls.
- **Owns:** policies, decisions, approvals, limits, stop switches. **Authority:** **sole** business authorization.
- **In/out:** proposed action plus authoritative facts → decision. **Depends:** identity, S12 (never S5 or S6 code).
- **Security:** separation of duties, parameter binding, expiry. **Failure:** fail closed. Re-evaluate at execution time.
- **Observe:** decision mix, denials. **Verify:** property, conflict, tamper and bypass tests.

### S8 Durable Workflow Orchestration
- **Mission/scope:** drive long-running cases through explicit states with retries, timers and compensation. **Excludes:** making authorization decisions.
- **Owns:** workflow instances and history. **Authority:** workflow state.
- **In/out:** events, approvals → commands. **Depends:** S7, gateway.
- **Security:** workers carry tenant context per task. **Failure:** resume from persisted state; stuck detection; versioned definitions.
- **Observe:** age by state, retries. **Verify:** crash-at-every-step tests.

### S9 Integration Fabric (with the execution gateway)
- **Mission/scope:** connectors for reads; the execution gateway for writes; verification reads. **Excludes:** policy.
- **Owns:** connector configuration, credential references, action attempts, external references. **Authority:** whether an attempt was made and what the provider returned.
- **In/out:** authorized action → attempt and outcome (`acknowledged`, `verified`, `failed`, `unknown`).
- **Security:** credentials in a secret manager, per-tenant, least scope, egress allow-list, webhook verification. **Failure:** circuit breaker, rate-limit backoff; unknown outcomes reconcile before retry.
- **Observe:** error and unknown rates, health. **Verify:** connector certification suite.

### S10 Execution Ledger and Evidence
- **Mission/scope:** append-only evidence of decisions, approvals, attempts, verification, corrections. **Excludes:** being the source of current business state.
- **Owns:** evidence records. **Authority:** history of what happened.
- **In/out:** records from S7–S9 → audit queries. **Depends:** S12.
- **Security:** insert-only database role, hash chain per tenant, personal data held by reference. **Failure:** if evidence cannot be written, the consequential action does not proceed. Restore with chain verification.
- **Observe:** write failures, chain checks. **Verify:** tamper tests.

### S11 Outcome Analytics
- **Mission/scope:** metrics with defined denominators and lineage. **Excludes:** operational authority.
- **Owns:** projections only. **In/out:** events → reports.
- **Security:** tenant-scoped; no cross-tenant aggregates without approval. **Failure:** rebuildable from events.
- **Observe:** projection lag. **Verify:** recomputation matches.

### S12 Reliability and Governance Control Plane
- **Mission/scope:** tenancy, configuration, entitlements, retention, observability, emergency controls. **Excludes:** business decisions.
- **Owns:** tenants, configuration versions, entitlements, retention rules. **Authority:** tenant lifecycle.
- **Security:** privileged access, dual control for high-impact changes. **Failure:** last known good configuration for reads; deny privileged changes.
- **Observe:** admin actions. **Verify:** privilege and lifecycle tests.

Platform identity and access (Phase 6) is a shared module used by S7 and S12.

## 4. Domain and bounded context map

| Context | Aggregates | Upstream of |
|---------|-----------|-------------|
| Tenancy and Identity | Tenant, User, Role, ServiceIdentity | all |
| Conversation | Interaction, Conversation, Message | Case |
| Customer | Customer, IdentityLink | Case, Recommendation |
| Case (Support) | Case/Ticket, ResolutionContract | Workflow |
| Knowledge | Source, Document, Version | Recommendation |
| Recommendation | Recommendation | Decision (as untrusted input) |
| Decision and Authority | Policy, Decision, Approval, AuthorizedAction | Execution |
| Execution | WorkflowInstance, ActionAttempt, Verification | Evidence |
| Evidence | LedgerEntry, Correction | Analytics |
| Commercial | Plan, Entitlement, UsageRecord | Tenancy checks |

**Prohibited:** Intelligence → Execution; any context → another context's tables; Analytics → operational writes.

## 5. Authority and data ownership

| Critical fact | Single authority | Others may |
|---------------|------------------|------------|
| Tenant membership | Tenancy | Read |
| Permission of an action | S7 | Request |
| Order, shipment, payment state | External system of record | Cache observations with time |
| Whether an attempt happened | Execution gateway | Read |
| Whether an outcome is verified | Verifier, under the resolution contract | Read |
| Case status | Case context | Request transitions |
| Historical record | Ledger | Append corrections |
| Model output | Nobody: it is a proposal | Validate |

**Action attempt states**

```text
authorized → dispatched → acknowledged → verified
                 │             ├──────→ verification_failed
                 │             └──────→ unknown
                 ├→ rejected (no effect)
                 └→ unknown → reconciling → verified | failed_no_effect | needs_human
```

`failed_no_effect` requires positive evidence of no effect. A timeout is `unknown`. A case is `resolved` only when its resolution contract's acceptance criteria are met.

## 6. Interface and contract inventory

| ID | Contract | Producer → consumer | Phase |
|----|----------|---------------------|-------|
| IF-01 | Public and workspace REST API (OpenAPI) | API → web client | 8, 21 |
| IF-02 | Inbound webhook and email intake | External → S1 | 8 |
| IF-03 | Event envelope: id, type, version, tenant, correlation, causation, time | All → all | 8 |
| IF-04 | Model invocation and result schema | Intelligence → S5 | 12 |
| IF-05 | Tool contract (read-only tools) | S6 → agents | 13 |
| IF-06 | Recommendation and proposed action | S6 → S7 | 15 |
| IF-07 | Authorized action | S7 → gateway | 16, 18 |
| IF-08 | Connector port: read, execute, verify, reconcile | S9 → adapters | 18, 22 |
| IF-09 | Evidence append | S7–S9 → S10 | 19 |
| IF-10 | Resolution contract | Case → workflow, verifier | 17, 20 |

All are UNDEFINED in detail until their phase. Versioning: additive changes within a version; breaking changes need a new version and a migration note.

## 7. Deployment architecture proposal

- **Local:** Docker Compose with PostgreSQL; external systems replaced by fakes; a Shopify development store when needed.
- **CI:** ephemeral database; no production credentials.
- **Staging and production:** separate cloud accounts; container API and worker; managed PostgreSQL with point-in-time recovery; secret manager and KMS; object storage for attachments. AWS is a candidate (ADR-008), Terraform the candidate tool.
- **One region** until Program VII justifies more. Every tenant record carries a region attribute from Phase 5 so this stays possible.
- No Redis, search cluster, message broker or data lake without a demonstrated requirement.
