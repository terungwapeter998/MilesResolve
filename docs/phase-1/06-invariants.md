# System Invariant Register

| Field | Value |
|---|---|
| Document ID | P1-D15 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 11-traceability.md |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 15 and directive §12. **None of these is enforced today**; each is a constitutional obligation on a later program. Evidence listed is what must be produced, not what exists.

## Mapping from Phase 0 identifiers

INV-01→INV-001; INV-02→INV-003, INV-015; INV-03→INV-004, INV-017; INV-04→INV-006, INV-007; INV-05→INV-008, INV-009; INV-06→INV-010, INV-011; INV-07→INV-012; INV-08→INV-016. The three-digit series supersedes the two-digit series.

## Register

### INV-001 — Tenant isolation

- **Formal statement:** For every operation, data read or written belongs to a tenant in the caller's authorized scope
- **Business rationale:** A leak between tenants ends customer trust and breaches privacy duties
- **Enforcement boundary:** Request context, data access layer, database row security, workers, caches, retrieval, exports
- **Responsible authority:** Authorization authority
- **Data or state:** tenant_id on every record, key and message
- **Threat or failure scenario:** Forged or missing tenant context; pooled connection reuse; administrative role bypass
- **Verification method:** Two-tenant adversarial tests on every path
- **Negative test case:** Actor of tenant A requests an object of tenant B by ID and receives nothing and a security event
- **Required evidence:** CI report per path
- **Exception policy:** None for tenant actors; platform access only through the exceptional access procedure
- **Enforced in (program, phase):** II, 5

### INV-002 — Server-side authority

- **Formal statement:** No access or business decision depends on a value or check supplied by a client
- **Business rationale:** Clients can be modified by anyone
- **Enforcement boundary:** API and worker entry points
- **Responsible authority:** Authorization authority
- **Data or state:** Session, membership, permissions
- **Threat or failure scenario:** Hidden button treated as a control; client-sent role or tenant
- **Verification method:** Direct API calls that bypass the UI
- **Negative test case:** A request with a forged role is refused
- **Required evidence:** API test report
- **Exception policy:** None
- **Enforced in (program, phase):** II, 6

### INV-003 — AI non-authority

- **Formal statement:** No model output grants a permission, authorizes an action, supplies an unconfirmed decision fact, or sets a verification state
- **Business rationale:** Model output is probabilistic and attacker-influenceable
- **Enforcement boundary:** Schema boundary between intelligence and policy; no dependency path to execution
- **Responsible authority:** Deterministic policy authority
- **Data or state:** Recommendation, Extraction, Decision inputs
- **Threat or failure scenario:** Injected text or wrong extraction changes eligibility or triggers execution
- **Verification method:** Forgery and injection tests; dependency check
- **Negative test case:** A model-extracted refund amount is offered as a decision fact and is rejected
- **Required evidence:** Test report, dependency check log
- **Exception policy:** None
- **Enforced in (program, phase):** III, 13; IV, 15

### INV-004 — Deterministic authorization

- **Formal statement:** Every consequential action has an authorization produced by versioned policy from recorded inputs and bound to exact parameters
- **Business rationale:** Decisions must be repeatable and attributable
- **Enforcement boundary:** Policy and authorization service; gateway re-check
- **Responsible authority:** Authorization authority
- **Data or state:** Decision, AuthorizedAction
- **Threat or failure scenario:** Missing, altered or forged authorization
- **Verification method:** Replay and tamper tests
- **Negative test case:** Gateway receives an action with a changed amount and refuses it
- **Required evidence:** Decision replay report
- **Exception policy:** None
- **Enforced in (program, phase):** IV, 15-16

### INV-005 — Human approval integrity

- **Formal statement:** Where approval is required, the approver holds that authority and the approval is unexpired, unrevoked and matches the parameters at dispatch
- **Business rationale:** Approval is the control for high-impact actions
- **Enforcement boundary:** Approval service and dispatch check
- **Responsible authority:** Authorization authority
- **Data or state:** Approval record
- **Threat or failure scenario:** Self-approval, stale or reused approval, approver lost role
- **Verification method:** Role, expiry, revocation and reuse tests
- **Negative test case:** An approval is replayed for a second refund and refused
- **Required evidence:** Test report, approval records
- **Exception policy:** None; emergency cannot create approval
- **Enforced in (program, phase):** IV, 16

### INV-006 — Execution durability

- **Formal statement:** A consequential operation has persisted intent and state before any external call and until terminal
- **Business rationale:** A crash must not lose or repeat work
- **Enforcement boundary:** Workflow store and execution gateway
- **Responsible authority:** Workflow authority
- **Data or state:** WorkflowInstance, ActionAttempt, business intent
- **Threat or failure scenario:** Crash between call and record
- **Verification method:** Kill tests at every step
- **Negative test case:** Worker killed after dispatch; restart neither forgets nor repeats
- **Required evidence:** Fault injection report
- **Exception policy:** None
- **Enforced in (program, phase):** IV, 17-18

### INV-007 — Idempotency

- **Formal statement:** One business intent produces at most one consequential effect through retries, duplicates and re-approvals
- **Business rationale:** Duplicate money movement is direct loss
- **Enforcement boundary:** Business intent key, unique constraints, provider key
- **Responsible authority:** Execution gateway
- **Data or state:** Intent and idempotency key
- **Threat or failure scenario:** Retry after timeout; second approval creates a second key
- **Verification method:** Concurrent duplicate and re-approval tests
- **Negative test case:** Two approvals for one intent produce one effect
- **Required evidence:** Simulator report, provider sandbox report
- **Exception policy:** An operation whose provider offers no key is not retried automatically
- **Enforced in (program, phase):** IV, 18

### INV-008 — Uncertain outcome preservation

- **Formal statement:** An outcome without positive evidence of success or of no effect is recorded as unknown
- **Business rationale:** False certainty causes wrong retries and false promises
- **Enforcement boundary:** Action state machine
- **Responsible authority:** Verification logic
- **Data or state:** ActionAttempt state
- **Threat or failure scenario:** Timeout treated as failure and retried
- **Verification method:** Lost-response simulation
- **Negative test case:** A timeout never yields success or failed state
- **Required evidence:** Simulation report
- **Exception policy:** None
- **Enforced in (program, phase):** IV, 18

### INV-009 — Outcome verification

- **Formal statement:** Business completion requires the evidence named in the action's verification rule; acknowledgement is not that evidence
- **Business rationale:** Accepted requests can fail later
- **Enforcement boundary:** Only the verifier sets verified
- **Responsible authority:** Verification logic
- **Data or state:** Verification record
- **Threat or failure scenario:** API 200 reported as refunded
- **Verification method:** No-effect simulation
- **Negative test case:** Provider accepts and never applies; state stays unverified
- **Required evidence:** Simulation report
- **Exception policy:** None
- **Enforced in (program, phase):** IV, 18

### INV-010 — Evidence attribution

- **Formal statement:** Every consequential decision and operation records actor, tenant, policy version, inputs and execution context
- **Business rationale:** Disputes and audits need attribution
- **Enforcement boundary:** Evidence writer in the same transaction as state
- **Responsible authority:** Evidence authority
- **Data or state:** LedgerEntry
- **Threat or failure scenario:** Action with no actor or policy reference
- **Verification method:** Completeness query and constraint tests
- **Negative test case:** Append without actor or policy version is rejected
- **Required evidence:** Completeness report
- **Exception policy:** None
- **Enforced in (program, phase):** IV, 19

### INV-011 — Evidence preservation

- **Formal statement:** Evidence is never altered or removed by correction; a correction is a new linked record
- **Business rationale:** History must be trustworthy
- **Enforcement boundary:** Insert-only grants, hash chain, independent verifier
- **Responsible authority:** Evidence authority
- **Data or state:** LedgerEntry, Correction
- **Threat or failure scenario:** Insider edits a record
- **Verification method:** Update, delete and tamper tests
- **Negative test case:** An update statement fails; an altered row is detected by the verifier
- **Required evidence:** Chain verification report
- **Exception policy:** Legally required erasure removes personal data held outside the ledger, never the record of the action
- **Enforced in (program, phase):** IV, 19

### INV-012 — Data integrity

- **Formal statement:** Each authoritative business invariant is enforced at the boundary that owns the data
- **Business rationale:** Application checks alone are bypassed by concurrency and other writers
- **Enforcement boundary:** Database constraints and owning module
- **Responsible authority:** Owning domain
- **Data or state:** All authoritative entities
- **Threat or failure scenario:** Lost update; negative or wrong-currency amount
- **Verification method:** Constraint and concurrency tests
- **Negative test case:** Concurrent refunds cannot exceed the order total
- **Required evidence:** SQL test report
- **Exception policy:** None
- **Enforced in (program, phase):** II, 7

### INV-013 — Customer identity integrity

- **Formal statement:** Customer identities are merged only by a deterministic rule on verified identifiers or an authorized human decision
- **Business rationale:** A wrong merge discloses data and misdirects actions
- **Enforcement boundary:** Identity service
- **Responsible authority:** Identity and context domain
- **Data or state:** IdentifierLink
- **Threat or failure scenario:** Similar names auto-merged by a model
- **Verification method:** Adversarial similar-identity set
- **Negative test case:** A probabilistic match alone creates no link
- **Required evidence:** False-merge report
- **Exception policy:** None
- **Enforced in (program, phase):** III, 9

### INV-014 — Knowledge authorization

- **Formal statement:** Retrieved knowledge is from the caller's tenant, permitted to the actor, published, and within validity
- **Business rationale:** Stale or foreign knowledge misleads or leaks
- **Enforcement boundary:** Retrieval filter before ranking
- **Responsible authority:** Knowledge governance
- **Data or state:** DocumentVersion state and access rule
- **Threat or failure scenario:** Withdrawn or poisoned document used
- **Verification method:** Isolation, withdrawal and expiry tests
- **Negative test case:** A withdrawn document is never returned
- **Required evidence:** Retrieval test report
- **Exception policy:** None
- **Enforced in (program, phase):** III, 11

### INV-015 — Tool containment

- **Formal statement:** A model can invoke only registered tools, with validated arguments, under the acting user's permissions
- **Business rationale:** Open tools turn injection into action
- **Enforcement boundary:** Tool registry and dispatcher
- **Responsible authority:** AI containment (governed intelligence)
- **Data or state:** ToolCall
- **Threat or failure scenario:** Unregistered tool or widened arguments
- **Verification method:** Injection red team
- **Negative test case:** A call to an unregistered tool is refused and logged
- **Required evidence:** Red-team report
- **Exception policy:** None
- **Enforced in (program, phase):** III, 13

### INV-016 — Failure containment

- **Formal statement:** A dependency failure does not corrupt authoritative state or cause an unauthorized or repeated consequential effect
- **Business rationale:** Failures are normal
- **Enforcement boundary:** Timeouts, breakers, bounded queues, fail-closed rules
- **Responsible authority:** Workflow authority
- **Data or state:** State machines, queues
- **Threat or failure scenario:** Retry storm; partial commit
- **Verification method:** Fault injection
- **Negative test case:** Evidence store down: no dispatch occurs
- **Required evidence:** Fault injection report
- **Exception policy:** None
- **Enforced in (program, phase):** IV, 17; VI, 27

### INV-017 — Policy conflict

- **Formal statement:** An unresolved conflict between applicable rules denies consequential execution
- **Business rationale:** Ambiguity must not be resolved by chance
- **Enforcement boundary:** Policy evaluator
- **Responsible authority:** Deterministic policy authority
- **Data or state:** Policy versions, Decision
- **Threat or failure scenario:** Rule order decides silently
- **Verification method:** Conflict property tests
- **Negative test case:** Two contradicting rules yield deny with both cited
- **Required evidence:** Test report
- **Exception policy:** None
- **Enforced in (program, phase):** IV, 15

### INV-018 — Authorization revocation

- **Formal statement:** Authorization revoked or expired before dispatch prevents dispatch; after dispatch the operation is reconciled and any reversal needs new authorization
- **Business rationale:** A sent request cannot be recalled
- **Enforcement boundary:** Dispatch check and workflow
- **Responsible authority:** Authorization authority
- **Data or state:** Approval, AuthorizedAction, ActionAttempt
- **Threat or failure scenario:** Revocation race with dispatch
- **Verification method:** Revocation timing tests
- **Negative test case:** Revoke while queued: nothing is sent
- **Required evidence:** Test report
- **Exception policy:** None
- **Enforced in (program, phase):** IV, 16-17

### INV-019 — Tenant lifecycle enforcement

- **Formal statement:** A suspended or deprovisioned tenant gets no user access and no new outbound effects
- **Business rationale:** Suspension must be effective
- **Enforcement boundary:** Entry points, workers, gateway
- **Responsible authority:** Platform control plane
- **Data or state:** Tenant state
- **Threat or failure scenario:** Queued job runs after suspension
- **Verification method:** Suspension tests with queued and running work
- **Negative test case:** Queued refund of a suspended tenant is not sent
- **Required evidence:** Test report
- **Exception policy:** Read-only reconciliation of already dispatched actions continues, as a platform duty
- **Enforced in (program, phase):** II, 5

### INV-020 — Accurate customer communication

- **Formal statement:** A customer-facing statement about an action or outcome is produced from the recorded state and never claims more than it
- **Business rationale:** A false promise harms the customer and the tenant
- **Enforcement boundary:** Outcome message templates selected by state
- **Responsible authority:** Verification logic
- **Data or state:** Verification state, message
- **Threat or failure scenario:** AI draft says refunded while pending
- **Verification method:** State-by-template tests; draft screening
- **Negative test case:** A free-text draft claiming completion for an unverified action cannot be sent
- **Required evidence:** Test report
- **Exception policy:** None
- **Enforced in (program, phase):** IV, 18; V, 20
