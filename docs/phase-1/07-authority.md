# System Authority and Responsibility Matrix

| Field | Value |
|---|---|
| Document ID | P1-D16 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 11-traceability.md |
| Related decisions | ADR-001, ADR-003 |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 16 and directive §7. Mandatory separation: **AI proposes. Deterministic decision authority evaluates. Authorization permits. Execution performs. Verification establishes the outcome. Evidence records what happened. Governance controls the system.**

Consequential operations fail closed when authority cannot be established.

## 1. Authority matrix

### AUT-01 — Customer interaction interpretation

- **Owner:** Governed intelligence capability
- **Inputs:** Normalized messages, context
- **Outputs:** Intent, entities, sentiment, uncertainty
- **Allowed:** Label, summarize, propose routing
- **Prohibited:** Decide eligibility; supply unconfirmed decision facts
- **Dependencies:** AI model access, interaction domain
- **Evidence produced:** Model and prompt version, source span
- **Failure behavior:** Mark uncertain; route to human
- **Verification:** Evaluation thresholds, forgery tests

### AUT-02 — Customer identity resolution

- **Owner:** Identity and context domain
- **Inputs:** Verified identifiers, connector records
- **Outputs:** Matched, ambiguous or unknown
- **Allowed:** Link on deterministic rule; human merge and split
- **Prohibited:** Merge on probabilistic inference
- **Dependencies:** Connectors, tenant context
- **Evidence produced:** Link record with rule or actor
- **Failure behavior:** Stay ambiguous
- **Verification:** False-merge set

### AUT-03 — Knowledge-source authorization

- **Owner:** Knowledge governance and access control
- **Inputs:** Source, version, access rule
- **Outputs:** Published or withdrawn state
- **Allowed:** Publish, expire, withdraw
- **Prohibited:** Let a document grant permission
- **Dependencies:** Identity, tenant
- **Evidence produced:** Approval and version history
- **Failure behavior:** Exclude the source
- **Verification:** Isolation and withdrawal tests

### AUT-04 — AI recommendation generation

- **Owner:** AI intelligence subsystem
- **Inputs:** Context, passages
- **Outputs:** Proposal with sources
- **Allowed:** Propose
- **Prohibited:** Decide, approve, execute
- **Dependencies:** Model gateway, knowledge
- **Evidence produced:** Recommendation record
- **Failure behavior:** No proposal; human handles
- **Verification:** Red team, schema tests

### AUT-05 — Business eligibility determination

- **Owner:** Deterministic policy authority
- **Inputs:** Authoritative or human-confirmed facts, policy version
- **Outputs:** Eligible, ineligible, needs review
- **Allowed:** Apply versioned rules
- **Prohibited:** Use model output as fact
- **Dependencies:** Policy registry, sources of record
- **Evidence produced:** Decision record
- **Failure behavior:** Deny or review
- **Verification:** Replay and property tests

### AUT-06 — Action authorization

- **Owner:** Authorization authority
- **Inputs:** Decision, actor, limits, approval
- **Outputs:** Authorized action or refusal
- **Allowed:** Bind parameters, set expiry, refuse
- **Prohibited:** Authorize without a decision
- **Dependencies:** Policy, identity
- **Evidence produced:** Authorization record
- **Failure behavior:** Refuse
- **Verification:** Tamper and bypass tests

### AUT-07 — Human approval

- **Owner:** Authorized human actor under policy
- **Inputs:** Exact parameters, facts, proposal
- **Outputs:** Approve or reject
- **Allowed:** Decide within own limit
- **Prohibited:** Approve own request where separation applies; approve beyond limit
- **Dependencies:** Authorization authority
- **Evidence produced:** Approver, time, displayed values
- **Failure behavior:** No approval, no action
- **Verification:** Role and expiry tests

### AUT-08 — Workflow state

- **Owner:** Durable workflow authority
- **Inputs:** Events, approvals, results
- **Outputs:** State transitions
- **Allowed:** Advance, time out, cancel
- **Prohibited:** Authorize; overwrite history
- **Dependencies:** Data store
- **Evidence produced:** Transition history
- **Failure behavior:** Pause and resume from state
- **Verification:** Crash tests

### AUT-09 — External action execution

- **Owner:** Controlled execution gateway
- **Inputs:** Authorized action
- **Outputs:** Attempt, provider reference
- **Allowed:** Dispatch once per intent
- **Prohibited:** Act without authorization or while stopped
- **Dependencies:** Connectors, credentials
- **Evidence produced:** Attempt record
- **Failure behavior:** Unknown state; reconcile
- **Verification:** Duplicate and fault tests

### AUT-10 — External outcome verification

- **Owner:** Verification and reconciliation logic
- **Inputs:** Read-back, signed events
- **Outputs:** Verified, failed, unknown
- **Allowed:** Set verification state
- **Prohibited:** Infer success from acknowledgement
- **Dependencies:** Connectors
- **Evidence produced:** Verification record with source and time
- **Failure behavior:** Remain unknown; escalate
- **Verification:** No-effect simulation

### AUT-11 — Execution evidence

- **Owner:** Evidence and ledger authority
- **Inputs:** Records from authorities
- **Outputs:** Append-only entries
- **Allowed:** Append, link corrections
- **Prohibited:** Update or delete
- **Dependencies:** Database
- **Evidence produced:** The ledger itself
- **Failure behavior:** Block dispatch
- **Verification:** Tamper tests

### AUT-12 — Tenant provisioning

- **Owner:** Platform control plane
- **Inputs:** Owner-approved request
- **Outputs:** Tenant and state
- **Allowed:** Create, suspend, deprovision
- **Prohibited:** Read tenant business data
- **Dependencies:** Identity
- **Evidence produced:** Lifecycle record
- **Failure behavior:** No partial tenant is active
- **Verification:** Lifecycle tests

### AUT-13 — Tenant access

- **Owner:** Identity and authorization controls
- **Inputs:** Credentials, membership
- **Outputs:** Session, permissions
- **Allowed:** Grant and revoke per role
- **Prohibited:** Trust client claims
- **Dependencies:** Identity provider
- **Evidence produced:** Sign-in and permission changes
- **Failure behavior:** Deny
- **Verification:** Matrix tests

### AUT-14 — Security policy

- **Owner:** Governed platform security authority
- **Inputs:** Threats, reviews
- **Outputs:** Platform security rules
- **Allowed:** Set floors tenants cannot lower
- **Prohibited:** Grant itself tenant data access
- **Dependencies:** Change control
- **Evidence produced:** Amendment record
- **Failure behavior:** Keep last approved rules
- **Verification:** Review, negative configuration tests

### AUT-15 — Operational incident response

- **Owner:** Authorized operations personnel
- **Inputs:** Alerts, runbooks
- **Outputs:** Containment, recovery
- **Allowed:** Stop, isolate, restore; time-limited access
- **Prohibited:** Create business approvals; edit evidence
- **Dependencies:** Observability
- **Evidence produced:** Incident timeline
- **Failure behavior:** Escalate
- **Verification:** Drills

### AUT-16 — Governance and amendment

- **Owner:** Project Owner
- **Inputs:** Proposals, reviews
- **Outputs:** Approvals, exceptions
- **Allowed:** Approve baselines, accept risk
- **Prohibited:** Waive an invariant without an amendment
- **Dependencies:** Reviewers
- **Evidence produced:** Dated approval
- **Failure behavior:** Unapproved stays proposed
- **Verification:** Record inspection

## 2. Authority conflict rules

| Conflict | Rule |
|---|---|
| AI recommends an action policy prohibits | Policy wins; the recommendation is recorded as refused with the rule; a human may not override except through a policy permitting it |
| Two policies conflict | Deny (INV-017); raise to the policy owner |
| A human requests an action beyond their authority | Refuse; offer escalation to a holder of the authority |
| A tenant administrator tries to override platform security | Refuse; platform floors are not tenant-configurable; record security event |
| A platform operator tries to access tenant business data | Deny by default; only the exceptional access procedure in §3 |
| An external system reports conflicting state | The system of record wins for its own facts; block consequential action until reconciled; keep both observations |
| A workflow retries after an uncertain outcome | Reconcile first; retry only with the same intent key and proven provider idempotency, or proven no effect |
| An authorization expires during execution | Before dispatch: stop and re-authorize. After dispatch: reconcile (INV-018) |
| A customer identity becomes ambiguous | Suspend consequential actions for the case; human resolution |
| A required evidence source is unavailable | Fail closed for consequential actions; keep the case open and unverified |

## 3. Platform operator and tenant separation

| Access class | Who | Scope | Tenant business authority |
|---|---|---|---|
| Platform governance | Project Owner, platform security | Platform rules | None |
| Tenant administration | Tenant owner and administrator | One tenant | Configuration within floors |
| Tenant operational work | Agents, supervisors | One tenant, per role | Cases and approvals within limits |
| Customer-facing activity | End customer | Own cases | Requests only |
| Technical support access | Platform support | One tenant, on request | Read diagnostic metadata; no approvals |
| Security and incident response | Incident responder | As the incident requires | Containment only; no approvals |

**Exceptional access** requires: a named ticket or incident as reason; approval by a second authorized person (and the tenant, unless security containment cannot wait, in which case the tenant is told afterwards); scope limited to named tenant and data; a fixed duration, at most 8 hours, renewable only by new approval; every read and action logged and visible to the tenant; immediate revocation by the approver. It never confers approval or execution authority.

**Known technical limit:** a database superuser can bypass row security. Superuser access is therefore itself an exceptional-access event, and ledger checkpoints are kept outside the database.
