# Plane Interfaces, Data Model Baseline and Enforcement of the Operating Principle

> **Phase 2 note (2026-12-20, Phase 2 approved):** corrected where noted; the fuller approved revision is in `docs/phase-2/05-planes.md` and `10-data.md`.

Extends `03` for directive §4 and §9. Status: **PROPOSED**. Phase 7 refines the data model.

## 1. Interfaces between planes

| From → to | Interface | Data owner | Data that flows | Trust boundary | Failure behavior |
|-----------|-----------|-----------|-----------------|----------------|------------------|
| Experience → Interaction | IF-01, IF-02 | Interaction | Messages, commands | Client untrusted | Reject; client retries with idempotency key |
| Interaction → Intelligence | `interaction.received` | Interaction | Normalized message reference | Content untrusted | Queue; case stays visible to humans |
| Intelligence → Decision Authority | IF-06 | Intelligence (proposal only) | Proposed action, parameters, sources | Proposal untrusted; facts re-read by S7 | Discard proposal; human handles |
| Decision Authority → Execution | IF-07 | Policy-authz | Authorized action | Gateway re-verifies | No authorization, no dispatch |
| Execution → external | IF-08 | Execution | Provider request | External untrusted | Unknown state, reconcile |
| Execution → Data and Evidence | IF-09 | Ledger | Evidence records | Insert-only | No evidence write, no dispatch |
| Platform Control → all | tenant context, config, stop switches | Platform control | Context and versions | Privileged | Deny |
| Data and Evidence → Experience | reporting and audit API | Ledger, analytics | Tenant-scoped views | Permission checked | Show unavailable, never fabricate |

## 2. Canonical entity baseline

Every entity has `tenant_id` (except Tenant itself), an ID, creation time and, if mutable, a version. Foreign keys and unique constraints include `tenant_id`.

| Entity | Key fields |
|--------|-----------|
| Tenant | state, region, plan |
| User, ServiceIdentity, Role, PrivilegedGrant, Permission | subject, permissions, expiry |
| Customer, IdentifierLink | identifier type, verification level, source |
| Interaction, Conversation, Message | channel, provider message ID, received_at |
| Extraction, ModelInvocation, EvaluationRun, ToolCall | model and prompt version, source span |
| Source, Document, DocumentVersion | state, access rule, effective and expiry |
| Recommendation | inputs, model version, proposed action |
| Policy (versioned), Decision | input snapshot, rules fired, result |
| Approval | approver, parameter hash, expiry, revoked_at |
| AuthorizedAction | actor, action, resource, parameter hash, policy version, limits, approval, expiry |
| BusinessIntent (every consequential action type) | resource reference, action type, amount minor units, currency, **idempotency key**, open flag |
| ActionAttempt, Verification | state, external reference, evidence source, read_at |
| Case, ResolutionContract | state, objective, required evidence, acceptance criteria |
| WorkflowInstance, StopSwitch | definition version, state; scope |
| LedgerEntry | sequence, previous hash, record type, references |
| OutboxEvent | type, version, correlation, causation |
| CredentialRef, ConfigVersion, RetentionRule, Entitlement, UsageRecord, MetricDefinition, Incident | per owning subsystem |

## 3. Operating principle, enforced

| Step | Boundary | Data model | Interface | Policy | State | Test |
|------|----------|-----------|-----------|--------|-------|------|
| AI proposes | Intelligence has no write path | Recommendation | IF-06 | Schema validation | proposed | Forgery test |
| Authority evaluates | S7 only | Decision | IF-06 | Versioned rules, fail closed | permitted, denied, needs_approval | Replay and property |
| Authorization permits | Parameter-bound record | Approval, AuthorizedAction | IF-07 | Limits, separation of duties | authorized | Tamper, expiry |
| Execution performs | Worker process only | ActionAttempt | IF-08 | Stop switches | dispatched | Crash, duplicate |
| Verification establishes | Separate read | Verification | IF-10 | Resolution contract | verified, failed, unknown | No-effect simulation |
| Evidence records | Insert-only | LedgerEntry | IF-09 | Retention | appended | Tamper |
| Governance controls | Privileged plane | StopSwitch, ConfigVersion | admin API | Dual control | stopped, active | Stop tests |
