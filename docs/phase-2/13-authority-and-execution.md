# Decision and Execution Authority Architecture

| Field | Value |
|---|---|
| Document ID | P2-D37 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | ADR-023, ADR-024, ADR-025 |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverable 37; directive §13. AI proposes, deterministic authority evaluates, authorization permits, execution performs, verification establishes, evidence records, governance controls.

## 1. Lifecycle

### Interaction

- **Input:** Provider message
- **Output:** Stored interaction
- **Responsible domain:** BC-03
- **Authoritative state:** Raw message
- **Trust level:** Untrusted
- **Validation:** Signature, size, dedup
- **Failure behavior:** Not acknowledged
- **Evidence:** Receipt
- **Permitted transitions:** received to stored
- **Prohibited transitions:** Processing before storing

### Context

- **Input:** Identifiers, connector reads
- **Output:** Matched, ambiguous, unknown
- **Responsible domain:** BC-04
- **Authoritative state:** Identity link
- **Trust level:** Verified rules only
- **Validation:** Deterministic match
- **Failure behavior:** Stay unresolved
- **Evidence:** Link basis
- **Permitted transitions:** unknown to matched
- **Prohibited transitions:** Probabilistic merge

### Intelligence

- **Input:** Message, context, passages
- **Output:** Extraction with uncertainty
- **Responsible domain:** BC-08
- **Authoritative state:** Extraction
- **Trust level:** Untrusted
- **Validation:** Schema
- **Failure behavior:** Human triage
- **Evidence:** Model and prompt version
- **Permitted transitions:** requested to proposed
- **Prohibited transitions:** Writing any business state

### Recommendation

- **Input:** Extraction, context
- **Output:** Proposal with parameters
- **Responsible domain:** BC-08
- **Authoritative state:** Recommendation
- **Trust level:** Untrusted
- **Validation:** Schema, registered action type
- **Failure behavior:** No proposal
- **Evidence:** Inputs and sources
- **Permitted transitions:** proposed to used or discarded
- **Prohibited transitions:** Proposal to authorized

### Policy evaluation

- **Input:** Proposal, trusted facts
- **Output:** Decision
- **Responsible domain:** BC-09
- **Authoritative state:** Decision
- **Trust level:** Trusted code, claims marked
- **Validation:** Fact source check
- **Failure behavior:** Deny or review
- **Evidence:** Inputs, version, rules
- **Permitted transitions:** to permit, deny, require_approval
- **Prohibited transitions:** Permit on missing fact

### Authorization

- **Input:** Permit
- **Output:** Authorized action and limit reservation
- **Responsible domain:** BC-09
- **Authoritative state:** AuthorizedAction
- **Trust level:** Trusted
- **Validation:** Parameters bound, stop and tenant state
- **Failure behavior:** No record
- **Evidence:** Authorization entry
- **Permitted transitions:** issued
- **Prohibited transitions:** Issue without decision

### Approval

- **Input:** Decision requiring it
- **Output:** Approval or rejection
- **Responsible domain:** BC-09
- **Authoritative state:** Approval
- **Trust level:** Authenticated person
- **Validation:** Role, limit, not the requester
- **Failure behavior:** Expires unapproved
- **Evidence:** Values shown, approver
- **Permitted transitions:** requested to approved, rejected, expired
- **Prohibited transitions:** Self-approval; approval of changed values

### Durable workflow

- **Input:** Authorization
- **Output:** Steps and timers
- **Responsible domain:** BC-10
- **Authoritative state:** WorkflowInstance
- **Trust level:** Trusted
- **Validation:** Definition version
- **Failure behavior:** Resume from state
- **Evidence:** History
- **Permitted transitions:** running, waiting
- **Prohibited transitions:** Skipping verification

### Execution

- **Input:** Authorized action
- **Output:** Attempt
- **Responsible domain:** BC-11
- **Authoritative state:** BusinessIntent, ActionAttempt
- **Trust level:** Provider untrusted
- **Validation:** Claim checks
- **Failure behavior:** unknown or rejected
- **Evidence:** Attempt entry
- **Permitted transitions:** authorized to dispatching to acknowledged
- **Prohibited transitions:** Call before persisting intent

### Outcome verification

- **Input:** Attempt, provider read
- **Output:** Verification
- **Responsible domain:** BC-11
- **Authoritative state:** Verification
- **Trust level:** Read-back
- **Validation:** Rule match and attribution
- **Failure behavior:** Stays unverified
- **Evidence:** Source and read time
- **Permitted transitions:** to verified, failed_no_effect, unknown
- **Prohibited transitions:** Verified from acknowledgement

### Evidence

- **Input:** Each change above
- **Output:** Ledger entry
- **Responsible domain:** BC-13
- **Authoritative state:** Chain
- **Trust level:** Trusted writers
- **Validation:** Type and tenant
- **Failure behavior:** Abort the change
- **Evidence:** The entry
- **Permitted transitions:** append only
- **Prohibited transitions:** Update or delete

### Customer communication

- **Input:** Verified state
- **Output:** Statement
- **Responsible domain:** BC-05 then BC-03
- **Authoritative state:** Case and outbound message
- **Trust level:** Template from state
- **Validation:** State-to-wording map
- **Failure behavior:** Hold message
- **Evidence:** Sent content
- **Permitted transitions:** queued to sent
- **Prohibited transitions:** Claim stronger than state

## 2. Decision architecture

Policies are typed, versioned rules (representation open, ADR-007). The version effective for the relevant date is selected per tenant and action type under platform floors; a tenant rule can only be stricter. Any deny wins; a conflict or missing fact yields deny or review (INV-017). The decision stores inputs with their sources, version, rules fired, result and explanation, and can be replayed.

## 3. Authorization architecture

An authorized action names actor, action, tenant, resource, parameter hash, risk tier, policy version, limits, approval reference and expiry. It is single use. Permission (BC-02) says who may ask; authorization (BC-09) grants one operation. Approval requires a different person from the requester for financial and account changes. Revocation, stop, tenant state, expiry and changed facts are re-checked in the claim transaction. A call already sent cannot be recalled.

## 4. Execution architecture

- **Idempotency identity:** the business intent (tenant, resource, action type, intent number). One open intent per resource and action type. A new authorization for the same intent reuses the key.
- **Provider key expiry:** where a provider forgets idempotency keys after a window (assumption to verify per provider), a retry after that window is allowed only after a read shows no effect.
- **Attribution:** verification must match the effect to our intent by reference or metadata. If the provider cannot, two equal effects cannot be told apart and the attempt goes to a human.
- **Outside changes:** effects made directly in the provider are read before dispatch and count toward cumulative limits. A change between that read and our call remains possible (residual risk).
- **Compensation:** a new authorized action, never a rollback.

## 5. Attempt state machine

This adds an explicit `dispatching` state to the Phase 0 machine: the intent to call is committed before the call, so a crash can never look like "not sent".

| From | To | Trigger | Guard | If interrupted here |
|---|---|---|---|---|
| (none) | authorized | Decision Authority | Evidence append in same transaction | Nothing happened; re-evaluate |
| authorized | dispatching | Execution claim | Authorization live, stop off, tenant active; committed before the call | Still authorized; safe to claim again |
| dispatching | acknowledged | Provider accepted | Provider reference stored | The call may have happened: treat as unknown |
| dispatching | rejected | Provider refused definitively | Refusal recorded; limit released | Treat as unknown until read |
| dispatching | unknown | Timeout, crash or lost response | Never retried directly | Reconcile |
| acknowledged | verified | Verifier | Rule evidence attributable to this intent | Read again |
| acknowledged | verification_failed | Verifier sees a contrary result | Human review | Read again |
| acknowledged | unknown | Deadline passed | Escalate | Read again |
| unknown | reconciling | Reconciler | Read by reference or key | Restart reconciliation |
| reconciling | verified | Evidence found | As verified | Read again |
| reconciling | failed_no_effect | Positive evidence of no effect | Limit released; retry allowed under the same intent | Read again |
| reconciling | needs_human | Inconclusive | Limit stays reserved | Already durable |
| authorized | cancelled | Revocation, expiry or stop before claim | Limit released | Already durable |
| needs_human | verified or failed_no_effect | Authorized person with evidence | Linked evidence entry | Already durable |
| verification_failed | needs_human | Automatic | Limit stays reserved | Already durable |

## 6. Evidence relationship

request → context references → recommendation → policy version → decision → approval → authorization → attempt(s) → acknowledgement → verification → final case outcome → corrections. Every entry carries tenant, case, intent and correlation IDs, so reconstruction needs neither model transcripts nor application logs.
