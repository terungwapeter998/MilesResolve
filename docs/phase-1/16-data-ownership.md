# Data Ownership and Information Responsibility Baseline

| Field | Value |
|---|---|
| Document ID | P1-D28 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | MRS-DAT-001 to 003, MRS-DAT-010, MRS-GOV-023, MRS-GOV-024 |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 28; directive §14. Principles only; schemas belong to Program II.

## Rules

1. AI summaries and extractions never become authoritative customer facts without human confirmation.
2. Analytics projections never drive transactional decisions.
3. Operational projections and caches name their source and age.
4. Where two systems hold a field, this table names which one wins.

## Categories

### Tenant records

- **Business owner:** Miles Platforms
- **Authoritative source:** Platform control plane
- **System of record:** MilesResolve
- **Tenant scope:** Self
- **Permitted readers:** Operators, tenant admins
- **Permitted writers:** Control plane
- **Lifecycle:** Provision to delete
- **Retention considerations:** Contract and legal duties
- **Correction authority:** Platform control
- **Evidence requirements:** Lifecycle changes
- **Class:** Authoritative

### User identities

- **Business owner:** Tenant
- **Authoritative source:** Identity provider and membership here
- **System of record:** Provider for credential, MilesResolve for membership
- **Tenant scope:** One tenant per session
- **Permitted readers:** Admins, identity service
- **Permitted writers:** Identity service
- **Lifecycle:** Invite to remove
- **Retention considerations:** Keep attribution after removal
- **Correction authority:** Tenant admin
- **Evidence requirements:** Grants and revocations
- **Class:** Authoritative

### Customer identities

- **Business owner:** Tenant
- **Authoritative source:** Verified identifiers and human decisions
- **System of record:** MilesResolve for links
- **Tenant scope:** One tenant
- **Permitted readers:** Permitted staff, policy
- **Permitted writers:** Identity domain
- **Lifecycle:** Create, link, split, erase
- **Retention considerations:** Erasure requests
- **Correction authority:** Senior agent
- **Evidence requirements:** Every merge and split
- **Class:** Authoritative

### Customer profiles

- **Business owner:** Tenant
- **Authoritative source:** Commerce or CRM
- **System of record:** External
- **Tenant scope:** One tenant
- **Permitted readers:** Permitted staff
- **Permitted writers:** Connector refresh only
- **Lifecycle:** Projection refreshed
- **Retention considerations:** Short; refetchable
- **Correction authority:** At source
- **Evidence requirements:** Observation time
- **Class:** Cached external

### Conversations

- **Business owner:** Tenant
- **Authoritative source:** Channel as received
- **System of record:** MilesResolve, or helpdesk for its thread
- **Tenant scope:** One tenant
- **Permitted readers:** Permitted staff, models minimized
- **Permitted writers:** Interaction domain
- **Lifecycle:** Open to archived
- **Retention considerations:** Personal data period
- **Correction authority:** Annotation only
- **Evidence requirements:** Origin and time
- **Class:** Authoritative record of receipt

### Messages

- **Business owner:** Tenant
- **Authoritative source:** Sender via channel
- **System of record:** MilesResolve raw copy
- **Tenant scope:** One tenant
- **Permitted readers:** As above
- **Permitted writers:** Interaction domain, immutable
- **Lifecycle:** Stored to erased
- **Retention considerations:** Shortest workable
- **Correction authority:** No edit; linked note
- **Evidence requirements:** Provider message ID
- **Class:** Authoritative record of receipt

### Tickets and cases

- **Business owner:** Tenant
- **Authoritative source:** MilesResolve for resolution state; helpdesk for its ticket thread and its status
- **System of record:** Split by field as stated
- **Tenant scope:** One tenant
- **Permitted readers:** Permitted staff
- **Permitted writers:** Case domain; sync writes helpdesk fields only
- **Lifecycle:** New to closed, reopen
- **Retention considerations:** Business and legal periods
- **Correction authority:** Supervisor
- **Evidence requirements:** State transitions
- **Class:** Authoritative

### Orders and order references

- **Business owner:** Tenant
- **Authoritative source:** Commerce platform
- **System of record:** Commerce platform
- **Tenant scope:** One tenant
- **Permitted readers:** Permitted staff, policy
- **Permitted writers:** Commerce only; we store references
- **Lifecycle:** External
- **Retention considerations:** Keep reference, not copy
- **Correction authority:** At source
- **Evidence requirements:** Snapshot used in decisions
- **Class:** Cached external

### Product information

- **Business owner:** Tenant
- **Authoritative source:** Commerce or catalogue
- **System of record:** External
- **Tenant scope:** One tenant
- **Permitted readers:** Staff, retrieval
- **Permitted writers:** Connector refresh
- **Lifecycle:** Versioned
- **Retention considerations:** Low sensitivity
- **Correction authority:** At source
- **Evidence requirements:** Source and time
- **Class:** Cached external

### Knowledge sources

- **Business owner:** Tenant
- **Authoritative source:** Tenant registration
- **System of record:** MilesResolve registry
- **Tenant scope:** One tenant
- **Permitted readers:** Admins
- **Permitted writers:** Knowledge owners
- **Lifecycle:** Register to retire
- **Retention considerations:** Contract
- **Correction authority:** Knowledge owner
- **Evidence requirements:** Owner and access rule
- **Class:** Authoritative

### Knowledge documents

- **Business owner:** Tenant
- **Authoritative source:** Source system
- **System of record:** Source for content, MilesResolve for publication state
- **Tenant scope:** One tenant
- **Permitted readers:** Per access rule
- **Permitted writers:** Ingestion; publisher
- **Lifecycle:** Draft to withdrawn
- **Retention considerations:** Delete propagates to chunks
- **Correction authority:** At source then re-ingest
- **Evidence requirements:** Versions and approvals
- **Class:** Authoritative publication state

### AI invocations

- **Business owner:** Miles Platforms and tenant
- **Authoritative source:** Gateway
- **System of record:** MilesResolve
- **Tenant scope:** One tenant
- **Permitted readers:** Operators metadata; reviewers content
- **Permitted writers:** Gateway
- **Lifecycle:** Append then expire
- **Retention considerations:** Content short, metadata longer
- **Correction authority:** No correction
- **Evidence requirements:** Model and prompt version
- **Class:** Execution record

### Recommendations

- **Business owner:** Tenant
- **Authoritative source:** AI subsystem
- **System of record:** MilesResolve
- **Tenant scope:** One tenant
- **Permitted readers:** Permitted staff
- **Permitted writers:** AI subsystem
- **Lifecycle:** Proposed, used or discarded
- **Retention considerations:** As case
- **Correction authority:** Superseded by new one
- **Evidence requirements:** Inputs and sources
- **Class:** Recommendation (AI-generated derived)

### Policy versions

- **Business owner:** Tenant, floors by platform
- **Authoritative source:** Approved publication
- **System of record:** Policy registry
- **Tenant scope:** Tenant or platform
- **Permitted readers:** Staff, evaluator
- **Permitted writers:** Policy owners with approval
- **Lifecycle:** Draft, published, retired
- **Retention considerations:** Keep while any decision refers
- **Correction authority:** New version only
- **Evidence requirements:** Author and approver
- **Class:** Authoritative

### Decisions

- **Business owner:** Tenant
- **Authoritative source:** Deterministic evaluator
- **System of record:** MilesResolve
- **Tenant scope:** One tenant
- **Permitted readers:** Permitted staff, auditor
- **Permitted writers:** Evaluator only
- **Lifecycle:** Immutable
- **Retention considerations:** As evidence
- **Correction authority:** New decision linked
- **Evidence requirements:** Inputs, version, result
- **Class:** Decision

### Authorizations

- **Business owner:** Tenant
- **Authoritative source:** Authorization service
- **System of record:** MilesResolve
- **Tenant scope:** One tenant
- **Permitted readers:** Gateway, auditor
- **Permitted writers:** Authorization service
- **Lifecycle:** Issued, used, expired, revoked
- **Retention considerations:** As evidence
- **Correction authority:** Revoke and reissue
- **Evidence requirements:** Parameter binding
- **Class:** Decision

### Approvals

- **Business owner:** Tenant
- **Authoritative source:** Authorized human
- **System of record:** MilesResolve
- **Tenant scope:** One tenant
- **Permitted readers:** Permitted staff, auditor
- **Permitted writers:** Approval service
- **Lifecycle:** Requested to closed
- **Retention considerations:** As evidence
- **Correction authority:** Revoke
- **Evidence requirements:** Approver and values shown
- **Class:** Evidence

### Workflow executions

- **Business owner:** Tenant
- **Authoritative source:** Workflow authority
- **System of record:** MilesResolve
- **Tenant scope:** One tenant
- **Permitted readers:** Operators metadata, staff
- **Permitted writers:** Workflow engine
- **Lifecycle:** Created to terminal
- **Retention considerations:** History with evidence
- **Correction authority:** Forward transitions only
- **Evidence requirements:** Transition history
- **Class:** Execution record

### External actions

- **Business owner:** Tenant
- **Authoritative source:** Gateway
- **System of record:** MilesResolve
- **Tenant scope:** One tenant
- **Permitted readers:** Staff, auditor
- **Permitted writers:** Gateway
- **Lifecycle:** Attempt lifecycle
- **Retention considerations:** As evidence
- **Correction authority:** Linked correction
- **Evidence requirements:** Intent, key, reference
- **Class:** Execution record

### External outcome evidence

- **Business owner:** Tenant
- **Authoritative source:** External system, read by verifier
- **System of record:** External; our observation here
- **Tenant scope:** One tenant
- **Permitted readers:** Staff, auditor
- **Permitted writers:** Verifier
- **Lifecycle:** Appended
- **Retention considerations:** As evidence
- **Correction authority:** New observation
- **Evidence requirements:** Source and read time
- **Class:** Evidence

### Audit records

- **Business owner:** Tenant and Miles Platforms
- **Authoritative source:** Evidence authority
- **System of record:** Ledger
- **Tenant scope:** Per tenant chain
- **Permitted readers:** Auditor, limited staff
- **Permitted writers:** Append only
- **Lifecycle:** Never edited
- **Retention considerations:** Legal periods to be set; no personal data inline
- **Correction authority:** Linked correction
- **Evidence requirements:** Chain verification
- **Class:** Evidence

### Analytics data

- **Business owner:** Tenant
- **Authoritative source:** Derived from events
- **System of record:** Projections
- **Tenant scope:** One tenant
- **Permitted readers:** Permitted staff
- **Permitted writers:** Projection jobs
- **Lifecycle:** Rebuildable
- **Retention considerations:** Aggregate where possible
- **Correction authority:** Fix source and rebuild
- **Evidence requirements:** Metric definition version
- **Class:** Analytics aggregate

### Usage and entitlements

- **Business owner:** Miles Platforms
- **Authoritative source:** Metering and plan records
- **System of record:** MilesResolve
- **Tenant scope:** One tenant
- **Permitted readers:** Tenant owner, finance
- **Permitted writers:** Metering, admin
- **Lifecycle:** Period based
- **Retention considerations:** Financial record periods
- **Correction authority:** Adjustment entry
- **Evidence requirements:** Source events
- **Class:** Authoritative
