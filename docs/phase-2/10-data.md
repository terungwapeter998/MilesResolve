# Data Ownership, Authority and Consistency

| Field | Value |
|---|---|
| Document ID | P2-D26, D27, D28 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | ADR-003, ADR-020 |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverables 26 to 28; directive §11. No schema is designed here. Ticket status versus case state follows P1-DEC-04.

## 1. Database ownership rules

1. One schema per context. Only the owning module's code reads or writes its tables; others use its interface or events.
2. No shared business tables. Every tenant table has `tenant_id` in keys and foreign keys, with forced row-level security.
3. Foreign keys cross schemas only to tenant identity; other cross-context references are IDs checked through the owner.
4. A transaction changes one context's tables, plus the evidence append and outbox insert through their ports. The one further exception is claim-time checks (IF-11).
5. Cross-context queries are served by projections owned by the reader, labelled with age.
6. Migrations belong to the owning module and run in one ordered pipeline with a separate migration role.

**Enforcement limit:** modules in one process share a database role, so rule 1 is enforced by dependency and SQL-access tests, not by the database. Database permissions separate only the API, worker, dispatcher, migrator and ledger-writer roles.

## 2. Data ownership register (26)

### Tenants

- **Owning context:** BC-01
- **Authoritative source:** Platform provisioning
- **System of record:** MilesResolve
- **Permitted writers:** BC-01
- **Permitted readers:** All modules
- **Tenant scope:** Itself
- **Lifecycle authority:** Platform
- **Consistency:** Strong
- **Correction:** Versioned change
- **Retention responsibility:** BC-15
- **Event publication:** tenant.state_changed

### Organizations

- **Owning context:** BC-01
- **Authoritative source:** Tenant onboarding
- **System of record:** MilesResolve
- **Permitted writers:** BC-01
- **Permitted readers:** Admins
- **Tenant scope:** One or more tenants under one organization
- **Lifecycle authority:** Platform
- **Consistency:** Strong
- **Correction:** Versioned change
- **Retention responsibility:** BC-15
- **Event publication:** tenant.state_changed

### Users

- **Owning context:** BC-02
- **Authoritative source:** Identity provider for credentials
- **System of record:** Provider for credentials; MilesResolve for membership
- **Permitted writers:** BC-02
- **Permitted readers:** Modules needing actor
- **Tenant scope:** Per membership
- **Lifecycle authority:** Tenant admin
- **Consistency:** Strong
- **Correction:** Versioned change
- **Retention responsibility:** BC-15
- **Event publication:** access.granted and revoked

### Roles and permissions

- **Owning context:** BC-02
- **Authoritative source:** Platform catalogue, tenant assignment
- **System of record:** MilesResolve
- **Permitted writers:** BC-02
- **Permitted readers:** All authorization checks
- **Tenant scope:** Catalogue global; assignment per tenant
- **Lifecycle authority:** Tenant admin within floors
- **Consistency:** Strong, read at check time
- **Correction:** New assignment
- **Retention responsibility:** BC-15
- **Event publication:** access.granted and revoked

### Customers

- **Owning context:** BC-04
- **Authoritative source:** Resolution from identifiers
- **System of record:** MilesResolve for the link; commerce for the account
- **Permitted writers:** BC-04
- **Permitted readers:** Case, Decision, Resolution
- **Tenant scope:** One tenant
- **Lifecycle authority:** BC-04
- **Consistency:** Strong
- **Correction:** Merge or split record
- **Retention responsibility:** BC-15 on erasure
- **Event publication:** customer.link_changed

### Customer identifiers

- **Owning context:** BC-04
- **Authoritative source:** Channel or commerce observation
- **System of record:** MilesResolve
- **Permitted writers:** BC-04
- **Permitted readers:** As customers
- **Tenant scope:** One tenant
- **Lifecycle authority:** BC-04
- **Consistency:** Strong uniqueness per tenant
- **Correction:** Unlink record
- **Retention responsibility:** BC-15
- **Event publication:** customer.link_changed

### Conversations

- **Owning context:** BC-03
- **Authoritative source:** Channel
- **System of record:** MilesResolve; helpdesk for its thread
- **Permitted writers:** BC-03
- **Permitted readers:** Case, Resolution
- **Tenant scope:** One tenant
- **Lifecycle authority:** BC-03
- **Consistency:** Local
- **Correction:** Annotation
- **Retention responsibility:** BC-15
- **Event publication:** interaction.received

### Messages

- **Owning context:** BC-03
- **Authoritative source:** Sender
- **System of record:** MilesResolve raw copy
- **Permitted writers:** BC-03
- **Permitted readers:** Permitted staff, Resolution minimized
- **Tenant scope:** One tenant
- **Lifecycle authority:** BC-03
- **Consistency:** Local; immutable
- **Correction:** Linked note
- **Retention responsibility:** BC-15
- **Event publication:** interaction.received

### Tickets and cases

- **Owning context:** BC-05
- **Authoritative source:** Case handling; helpdesk for ticket status
- **System of record:** MilesResolve for resolution state; helpdesk for ticket
- **Permitted writers:** BC-05
- **Permitted readers:** Staff, Workflow
- **Tenant scope:** One tenant
- **Lifecycle authority:** BC-05
- **Consistency:** Strong within case
- **Correction:** Transition history
- **Retention responsibility:** BC-15
- **Event publication:** case.state_changed

### Orders and external order references

- **Owning context:** BC-12
- **Authoritative source:** Commerce platform
- **System of record:** Commerce platform
- **Permitted writers:** BC-12 observations only
- **Permitted readers:** Decision, Case
- **Tenant scope:** One tenant
- **Lifecycle authority:** Provider
- **Consistency:** Re-read before effect
- **Correction:** At source
- **Retention responsibility:** BC-12 observations
- **Event publication:** provider.event_observed

### Products and external references

- **Owning context:** BC-12
- **Authoritative source:** Commerce or catalogue
- **System of record:** External
- **Permitted writers:** BC-12
- **Permitted readers:** Resolution, Case
- **Tenant scope:** One tenant
- **Lifecycle authority:** Provider
- **Consistency:** Eventual
- **Correction:** At source
- **Retention responsibility:** BC-12
- **Event publication:** provider.event_observed

### Knowledge sources

- **Owning context:** BC-06
- **Authoritative source:** Tenant registration
- **System of record:** MilesResolve
- **Permitted writers:** BC-06
- **Permitted readers:** Admins
- **Tenant scope:** One tenant
- **Lifecycle authority:** Knowledge owner
- **Consistency:** Strong
- **Correction:** Versioned
- **Retention responsibility:** BC-06
- **Event publication:** knowledge.published

### Knowledge documents

- **Owning context:** BC-06
- **Authoritative source:** Source system
- **System of record:** Source for content; MilesResolve for publication
- **Permitted writers:** BC-06
- **Permitted readers:** Per access rule
- **Tenant scope:** One tenant
- **Lifecycle authority:** Knowledge owner
- **Consistency:** Publication strong; index eventual
- **Correction:** Re-ingest
- **Retention responsibility:** BC-06 including chunks
- **Event publication:** knowledge.published and withdrawn

### AI invocations

- **Owning context:** BC-07
- **Authoritative source:** Gateway
- **System of record:** MilesResolve
- **Permitted writers:** BC-07
- **Permitted readers:** Operators metadata; reviewers content
- **Tenant scope:** One tenant
- **Lifecycle authority:** BC-07
- **Consistency:** Local append
- **Correction:** None
- **Retention responsibility:** BC-07
- **Event publication:** model.invoked

### Recommendations

- **Owning context:** BC-08
- **Authoritative source:** Resolution Intelligence
- **System of record:** MilesResolve
- **Permitted writers:** BC-08
- **Permitted readers:** Case, Decision
- **Tenant scope:** One tenant
- **Lifecycle authority:** BC-08
- **Consistency:** Local
- **Correction:** Superseding record
- **Retention responsibility:** BC-15
- **Event publication:** recommendation.proposed

### Policy definitions

- **Owning context:** BC-09
- **Authoritative source:** Tenant authoring under floors
- **System of record:** MilesResolve
- **Permitted writers:** BC-09
- **Permitted readers:** Evaluator, admins
- **Tenant scope:** Tenant or platform
- **Lifecycle authority:** Policy owner
- **Consistency:** Strong
- **Correction:** New version
- **Retention responsibility:** BC-15
- **Event publication:** config.published

### Policy versions

- **Owning context:** BC-09
- **Authoritative source:** Approved publication
- **System of record:** MilesResolve
- **Permitted writers:** BC-09
- **Permitted readers:** Evaluator, auditor
- **Tenant scope:** Tenant or platform
- **Lifecycle authority:** Approver
- **Consistency:** Immutable
- **Correction:** New version
- **Retention responsibility:** Kept while a decision refers
- **Event publication:** config.published

### Decisions

- **Owning context:** BC-09
- **Authoritative source:** Evaluator
- **System of record:** MilesResolve
- **Permitted writers:** BC-09
- **Permitted readers:** Case, auditor
- **Tenant scope:** One tenant
- **Lifecycle authority:** Immutable
- **Consistency:** Same transaction as evidence
- **Correction:** New linked decision
- **Retention responsibility:** BC-13
- **Event publication:** decision.made

### Approvals

- **Owning context:** BC-09
- **Authoritative source:** Authorized person
- **System of record:** MilesResolve
- **Permitted writers:** BC-09
- **Permitted readers:** Staff, auditor
- **Tenant scope:** One tenant
- **Lifecycle authority:** BC-09
- **Consistency:** Strong with authorization
- **Correction:** Revocation
- **Retention responsibility:** BC-13
- **Event publication:** approval.recorded

### Workflow instances

- **Owning context:** BC-10
- **Authoritative source:** Engine
- **System of record:** MilesResolve or engine store
- **Permitted writers:** BC-10
- **Permitted readers:** Staff, operators metadata
- **Tenant scope:** One tenant
- **Lifecycle authority:** BC-10
- **Consistency:** Local plus reconciliation
- **Correction:** Forward transitions
- **Retention responsibility:** BC-10
- **Event publication:** workflow.state_changed

### Action requests

- **Owning context:** BC-09 authorization; BC-11 intent
- **Authoritative source:** Authorization and intent creation
- **System of record:** MilesResolve
- **Permitted writers:** BC-09 and BC-11, separate tables
- **Permitted readers:** Workflow, auditor
- **Tenant scope:** One tenant
- **Lifecycle authority:** BC-11 for intent
- **Consistency:** Strong: intent uniqueness
- **Correction:** Close and open new intent
- **Retention responsibility:** BC-13
- **Event publication:** action.authorized

### External execution attempts

- **Owning context:** BC-11
- **Authoritative source:** Gateway and verifier
- **System of record:** MilesResolve for attempts; provider for effect
- **Permitted writers:** BC-11
- **Permitted readers:** Case, auditor
- **Tenant scope:** One tenant
- **Lifecycle authority:** BC-11
- **Consistency:** Local commit before and after call; reconciliation
- **Correction:** Linked entry
- **Retention responsibility:** BC-13
- **Event publication:** action.state_changed

### Execution evidence

- **Owning context:** BC-13
- **Authoritative source:** Authoritative modules
- **System of record:** MilesResolve ledger
- **Permitted writers:** Append port only
- **Permitted readers:** Auditor, permitted staff
- **Tenant scope:** One chain per tenant
- **Lifecycle authority:** BC-13
- **Consistency:** Atomic with the state change
- **Correction:** Correction entry
- **Retention responsibility:** BC-13 with BC-15 holds
- **Event publication:** evidence.checkpointed

### Audit records

- **Owning context:** BC-13
- **Authoritative source:** Administrative and security actions
- **System of record:** Ledger
- **Permitted writers:** Append port
- **Permitted readers:** Auditor, security
- **Tenant scope:** Tenant or platform chain
- **Lifecycle authority:** BC-13
- **Consistency:** Atomic with the action
- **Correction:** Correction entry
- **Retention responsibility:** BC-13
- **Event publication:** none

### Analytics projections

- **Owning context:** BC-14
- **Authoritative source:** Derived from events
- **System of record:** Projections, not authoritative
- **Permitted writers:** Projectors
- **Permitted readers:** Permitted users
- **Tenant scope:** One tenant
- **Lifecycle authority:** BC-14
- **Consistency:** Eventual
- **Correction:** Fix source and rebuild
- **Retention responsibility:** BC-14
- **Event publication:** none

### Subscriptions

- **Owning context:** BC-01
- **Authoritative source:** Commercial agreement
- **System of record:** MilesResolve until a billing system exists
- **Permitted writers:** BC-01
- **Permitted readers:** Tenant owner, platform
- **Tenant scope:** One tenant
- **Lifecycle authority:** Platform
- **Consistency:** Strong
- **Correction:** Adjustment record
- **Retention responsibility:** BC-15
- **Event publication:** tenant.state_changed

### Entitlements

- **Owning context:** BC-01
- **Authoritative source:** Plan
- **System of record:** MilesResolve
- **Permitted writers:** BC-01
- **Permitted readers:** All quota checks
- **Tenant scope:** One tenant
- **Lifecycle authority:** Platform
- **Consistency:** Read-your-writes
- **Correction:** Versioned change
- **Retention responsibility:** BC-15
- **Event publication:** config.published

### Usage measurements

- **Owning context:** BC-01
- **Authoritative source:** Source events
- **System of record:** MilesResolve
- **Permitted writers:** BC-01
- **Permitted readers:** Tenant owner
- **Tenant scope:** One tenant
- **Lifecycle authority:** BC-01
- **Consistency:** Eventual, deduplicated by event
- **Correction:** Adjustment entry
- **Retention responsibility:** BC-15
- **Event publication:** usage.recorded

## 3. Data authority matrix (27)

| Category | Owner | System of record | Writers |
|---|---|---|---|
| Tenants | BC-01 | MilesResolve | BC-01 |
| Organizations | BC-01 | MilesResolve | BC-01 |
| Users | BC-02 | Provider for credentials; MilesResolve for membership | BC-02 |
| Roles and permissions | BC-02 | MilesResolve | BC-02 |
| Customers | BC-04 | MilesResolve for the link; commerce for the account | BC-04 |
| Customer identifiers | BC-04 | MilesResolve | BC-04 |
| Conversations | BC-03 | MilesResolve; helpdesk for its thread | BC-03 |
| Messages | BC-03 | MilesResolve raw copy | BC-03 |
| Tickets and cases | BC-05 | MilesResolve for resolution state; helpdesk for ticket | BC-05 |
| Orders and external order references | BC-12 | Commerce platform | BC-12 observations only |
| Products and external references | BC-12 | External | BC-12 |
| Knowledge sources | BC-06 | MilesResolve | BC-06 |
| Knowledge documents | BC-06 | Source for content; MilesResolve for publication | BC-06 |
| AI invocations | BC-07 | MilesResolve | BC-07 |
| Recommendations | BC-08 | MilesResolve | BC-08 |
| Policy definitions | BC-09 | MilesResolve | BC-09 |
| Policy versions | BC-09 | MilesResolve | BC-09 |
| Decisions | BC-09 | MilesResolve | BC-09 |
| Approvals | BC-09 | MilesResolve | BC-09 |
| Workflow instances | BC-10 | MilesResolve or engine store | BC-10 |
| Action requests | BC-09 authorization; BC-11 intent | MilesResolve | BC-09 and BC-11, separate tables |
| External execution attempts | BC-11 | MilesResolve for attempts; provider for effect | BC-11 |
| Execution evidence | BC-13 | MilesResolve ledger | Append port only |
| Audit records | BC-13 | Ledger | Append port |
| Analytics projections | BC-14 | Projections, not authoritative | Projectors |
| Subscriptions | BC-01 | MilesResolve until a billing system exists | BC-01 |
| Entitlements | BC-01 | MilesResolve | BC-01 |
| Usage measurements | BC-01 | MilesResolve | BC-01 |

## 4. Cross-domain consistency (28)

| Operation | Model | Invariant or requirement |
|---|---|---|
| Authorize an action and reserve limits | Strong, one transaction | MRS-DEC-008 |
| Claim an authorization and check stop and tenant state | Strong, one transaction | INV-018, INV-019 |
| State change with evidence and event | Strong, one transaction through ports | INV-010, INV-016 |
| Business intent uniqueness | Strong, unique constraint | INV-007 |
| External effect with internal record | Persist intent, call, record, reconcile | INV-006, INV-008 |
| Case state after action outcome | Eventual via event, with age alert | MRS-MIS-001 |
| Knowledge index after publication | Eventual; withdrawal checked at query time | INV-014 |
| Permission change to later checks | Read-your-writes at the check | INV-002 |
| Usage and analytics | Eventual, rebuildable | MRS-SYS-002 |
| Erasure across contexts | Coordinated process with per-context confirmation | MRS-GOV-024 |
| Offboarding deletion | Coordinated, compensation not possible; holds checked first | MRS-TEN-011 |

No distributed transaction is used. Where an external system is involved, consistency is reached by reconciliation, and compensation is a new authorized action.
