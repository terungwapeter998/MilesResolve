# System Architecture

> **Phase 2 note (2026-12-20, Phase 2 approved):** corrected where noted; the fuller approved revision is in `docs/phase-2/04-system-architecture.md`.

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

**The one critical boundary.** `dispatching` is committed before the provider call, so a crash never looks like "not sent". Only `execution-gateway` holds credential access for external writes, and it accepts only an *authorized action*: a record created by `policy-authz` that names tenant, actor, action, resource, parameter hash, policy version, limits, approval reference and expiry. The intelligence modules have no dependency path to the gateway. An architecture test enforces this. Write credentials are loaded only by the **worker process**, under its own database role; the API process has none. Reads may use separate read-only credentials in the API process where the provider can separate them. Each business intent (for example one refund of one order) owns one idempotency key, stored before first dispatch and reused on every retry, and only one intent per order and action type may be open until it reaches a terminal state.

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

S1 Interaction Gateway, S2 Identity and Context, S3 Customer Intelligence, S4 Knowledge, S5 Model Gateway, S6 Decision Intelligence, S7 Policy and Authorization, S8 Workflow, S9 Integration Fabric and Execution Gateway, S10 Ledger and Evidence, S11 Analytics, S12 Control Plane. Full specifications: [14-subsystems.md](14-subsystems.md). Only S7 grants business authority.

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
authorized → dispatching → acknowledged → verified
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
