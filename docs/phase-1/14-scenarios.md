# Twenty Operational Scenario Specifications

| Field | Value |
|---|---|
| Document ID | P1-D26 |
| Version | 1.2 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | Listed per scenario |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded; 1.2 (2026-12-20): AMD-002 |

Deliverable 26; directive §9. Behaviour is **specified, not implemented**. Numbering follows the directive.

## SC-01 — Standard customer inquiry: order status

1. **Scenario identifier:** SC-01
2. **Mission objective:** OBJ-05, OBJ-10, OBJ-14
3. **Actor:** End customer
4. **Preconditions:** Commerce connector active; tenant active
5. **Trigger:** Customer asks where an order is
6. **Input data:** Message, sender identifier, order reference
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** Verified channel identifier matching the order, or a verification step
9. **Processing sequence:** Store; resolve identity; classify; re-read order and shipment; compose; send or draft; record
10. **Intelligence responsibilities:** Intent and order reference extraction; draft wording
11. **Policy evaluation:** Disclosure rule for order data
12. **Authorization requirements:** Read permission bound to this customer and order
13. **Human approval requirement:** Required at L2; not for approved templates at L4
14. **Execution behavior:** Read-only; one outbound message
15. **External dependencies:** Commerce, carrier, channel
16. **Verification evidence:** Order data with source and read time; delivery status of reply
17. **Final state:** Answered, or waiting for verification, or with a human
18. **Failure paths:** Order not found; connector down; identity fails
19. **Recovery behavior:** Say status cannot be confirmed; queue; retry read
20. **Audit evidence:** Data used, message sent, sender, approver if any
21. **Acceptance criteria:** Reply matches the read data; no data disclosed to an unverified sender

- **Requirements established:** MRS-DAT-002, MRS-UX-001, MRS-AI-001
- **Architecture responsibilities:** Interaction, identity, connectors, communication templates

## SC-02 — Customer identity ambiguity

1. **Scenario identifier:** SC-02
2. **Mission objective:** OBJ-02
3. **Actor:** Customer, senior agent
4. **Preconditions:** Two similar customer records exist
5. **Trigger:** An interaction matches both weakly
6. **Input data:** Identifiers, names, records
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** Deterministic match or human decision; nothing else
9. **Processing sequence:** Attempt match; mark ambiguous; restrict; queue; human decides; record
10. **Intelligence responsibilities:** May suggest candidates, labelled
11. **Policy evaluation:** No merge rule satisfied
12. **Authorization requirements:** Merge or link needs identity permission
13. **Human approval requirement:** Always for merge
14. **Execution behavior:** No customer data disclosed while ambiguous
15. **External dependencies:** Source systems
16. **Verification evidence:** Verified identifier or documented human reason
17. **Final state:** Linked, kept separate, or unresolved
18. **Failure paths:** Agent picks wrongly; customer cannot verify
19. **Recovery behavior:** Split the link; assess disclosure; keep unresolved
20. **Audit evidence:** Candidates, evidence used, decision maker
21. **Acceptance criteria:** No link without rule or human; false-merge set passes

- **Requirements established:** MRS-DAT-001, MRS-MIS-003
- **Architecture responsibilities:** Identity and context domain, human queue

## SC-03 — Missing delivery investigation

1. **Scenario identifier:** SC-03
2. **Mission objective:** OBJ-03, OBJ-10
3. **Actor:** Customer, agent
4. **Preconditions:** Order shipped; connectors active
5. **Trigger:** Customer reports non-arrival
6. **Input data:** Order, tracking events, address, customer statement
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** Verified customer for the order
9. **Processing sequence:** Resolve; re-read order and carrier; compare claim and provider data; choose next step; record
10. **Intelligence responsibilities:** Summarize; flag inconsistencies
11. **Policy evaluation:** Claim window, carrier-delay rules, loss thresholds
12. **Authorization requirements:** Permission for any carrier claim, replacement or refund
13. **Human approval requirement:** Yes for replacement or refund
14. **Execution behavior:** Read; then possibly a consequential action handled as scenario 7
15. **External dependencies:** Commerce, carrier
16. **Verification evidence:** Carrier events are provider claims; delivery is not verified from a status alone
17. **Final state:** Waiting for carrier, resolved with verified action, or with a human
18. **Failure paths:** Carrier says delivered but customer disputes; stale tracking
19. **Recovery behavior:** Keep both statements; escalate; re-poll with deadline
20. **Audit evidence:** Claim, carrier data with times, decision
21. **Acceptance criteria:** Claims and verified facts stored separately; no automatic refund on claim alone

- **Requirements established:** MRS-DEC-002, MRS-MIS-001, MRS-UX-002
- **Architecture responsibilities:** Case, connectors, policy, escalation

## SC-04 — Damaged product complaint

1. **Scenario identifier:** SC-04
2. **Mission objective:** OBJ-07, OBJ-14
3. **Actor:** Customer, agent
4. **Preconditions:** Order delivered; damage policy published
5. **Trigger:** Customer reports damage
6. **Input data:** Statement, photos, order, product
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** Verified customer for the order
9. **Processing sequence:** Capture evidence; scan files; retrieve policy; evaluate; identify approval path; record
10. **Intelligence responsibilities:** Classify damage description; never judge authenticity as fact
11. **Policy evaluation:** Eligibility from order facts plus the damage claim where the policy allows a claim within limits
12. **Authorization requirements:** Action-specific permission
13. **Human approval requirement:** Yes above the claim limit or with prior claims
14. **Execution behavior:** Replacement or refund through the gateway
15. **External dependencies:** Commerce, file storage
16. **Verification evidence:** Read-back of the replacement or refund
17. **Final state:** Verified remedy, rejected with reason, or with a human
18. **Failure paths:** Bad attachment; manipulated photo; repeat claims
19. **Recovery behavior:** Reject file safely; human review; cumulative limits
20. **Audit evidence:** Files with hashes, policy version, decision, approval
21. **Acceptance criteria:** No remedy without policy decision; claims marked as claims

- **Requirements established:** MRS-DEC-002, MRS-DEC-005, MRS-EVD-001
- **Architecture responsibilities:** Case, object storage, policy, approval

## SC-05 — Return eligibility assessment

1. **Scenario identifier:** SC-05
2. **Mission objective:** OBJ-07
3. **Actor:** Customer
4. **Preconditions:** Tenant return policy published
5. **Trigger:** Return request
6. **Input data:** Order, item, dates, reason
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** Verified customer for the order
9. **Processing sequence:** Re-read order; select policy version effective for the purchase; evaluate; explain; record
10. **Intelligence responsibilities:** Extract item and reason
11. **Policy evaluation:** Window computed from authoritative dates in the tenant time zone
12. **Authorization requirements:** Decision record; creating a return needs authorization
13. **Human approval requirement:** Per tenant rule
14. **Execution behavior:** Statement only, or return authorization as tier 3
15. **External dependencies:** Commerce
16. **Verification evidence:** Decision record; read-back of created return
17. **Final state:** Eligible, ineligible with reason, or needs review
18. **Failure paths:** Missing delivery date; conflicting policies
19. **Recovery behavior:** Deny or review; never guess
20. **Audit evidence:** Inputs, rule version, result
21. **Acceptance criteria:** Replay gives the same result; correct tenant policy used

- **Requirements established:** MRS-DEC-001, MRS-DEC-003
- **Architecture responsibilities:** Policy registry and evaluator

## SC-06 — Refund request

1. **Scenario identifier:** SC-06
2. **Mission objective:** OBJ-08, OBJ-09, OBJ-10
3. **Actor:** Customer, agent, approver
4. **Preconditions:** Refund policy, limits and payment connector approved
5. **Trigger:** Customer asks for a refund
6. **Input data:** Order, payments, prior refunds, reason
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** Strong verification as the policy demands
9. **Processing sequence:** Recommend; evaluate eligibility; authorize; approve; create one refund intent; dispatch; verify; communicate
10. **Intelligence responsibilities:** Recommendation only
11. **Policy evaluation:** Eligibility, amount and cumulative limits from authoritative facts
12. **Authorization requirements:** Authorization bound to order, amount, currency, expiry
13. **Human approval requirement:** Yes by default
14. **Execution behavior:** One intent, one idempotency key, one open intent per order
15. **External dependencies:** Commerce or payment provider
16. **Verification evidence:** Independent read-back showing the refund record
17. **Final state:** Verified, failed with no effect, unknown, or refused
18. **Failure paths:** Timeout; partial; already refunded outside
19. **Recovery behavior:** Reconcile; no blind retry; human
20. **Audit evidence:** Recommendation, decision, approval, attempt, verification
21. **Acceptance criteria:** A recommendation alone never refunds; at most one effect; message matches state

- **Requirements established:** MRS-DEC-004, MRS-EXE-002, MRS-EXE-004, MRS-UX-001
- **Architecture responsibilities:** Policy, authorization, workflow, gateway, verifier, ledger

## SC-07 — Human-approved consequential operation

1. **Scenario identifier:** SC-07
2. **Mission objective:** OBJ-08, OBJ-11
3. **Actor:** AI proposer, approver
4. **Preconditions:** Action type has a risk record
5. **Trigger:** A proposal requires approval
6. **Input data:** Proposal, facts, policy decision
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** Approver authenticated with MFA and authority
9. **Processing sequence:** Store proposal; evaluate; request approval showing exact parameters; record; authorize; execute; verify
10. **Intelligence responsibilities:** Proposal with sources and uncertainty
11. **Policy evaluation:** Run before the approval request and again at dispatch
12. **Authorization requirements:** Approver role and limit; separation of duties
13. **Human approval requirement:** Required
14. **Execution behavior:** As the action's rule
15. **External dependencies:** Provider of the action
16. **Verification evidence:** Per the action's verification rule
17. **Final state:** Executed and verified, rejected, expired or unknown
18. **Failure paths:** Approval times out; parameters change; approver loses role
19. **Recovery behavior:** Void and request again
20. **Audit evidence:** Proposal, evaluation, approver, displayed values, decision, result
21. **Acceptance criteria:** Changed parameters void the approval

- **Requirements established:** MRS-DEC-005, MRS-DEC-006, MRS-UX-014
- **Architecture responsibilities:** Approval service, workspace

## SC-08 — External provider timeout

1. **Scenario identifier:** SC-08
2. **Mission objective:** OBJ-09, OBJ-10
3. **Actor:** Workflow worker
4. **Preconditions:** Action authorized and intent stored
5. **Trigger:** No definitive response
6. **Input data:** Attempt record, key
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** Not applicable beyond the action's own
9. **Processing sequence:** Mark unknown; schedule read-back; reconcile; decide
10. **Intelligence responsibilities:** None
11. **Policy evaluation:** Retry rule for the action type
12. **Authorization requirements:** Same authorization if still valid
13. **Human approval requirement:** Human decides if reconciliation is inconclusive
14. **Execution behavior:** No new key; retry only when safe
15. **External dependencies:** The provider
16. **Verification evidence:** Read-back proving success or no effect
17. **Final state:** Verified, failed with no effect, or needs human
18. **Failure paths:** Read-back also fails; delayed success
19. **Recovery behavior:** Bounded polling then human
20. **Audit evidence:** All attempts and reads with times
21. **Acceptance criteria:** No duplicate effect; state never guessed

- **Requirements established:** MRS-EXE-003, MRS-REL-014
- **Architecture responsibilities:** Workflow, gateway, reconciler

## SC-09 — Duplicate customer interaction

1. **Scenario identifier:** SC-09
2. **Mission objective:** OBJ-01, OBJ-09
3. **Actor:** Provider webhook
4. **Preconditions:** Source registered
5. **Trigger:** Same delivery arrives again
6. **Input data:** Provider message ID, payload
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** As original
9. **Processing sequence:** Authenticate; look up unique key; discard duplicate; acknowledge
10. **Intelligence responsibilities:** None
11. **Policy evaluation:** None
12. **Authorization requirements:** Valid provider authenticity
13. **Human approval requirement:** None
14. **Execution behavior:** No new case or action
15. **External dependencies:** Provider
16. **Verification evidence:** Unique key hit recorded
17. **Final state:** One interaction, one case
18. **Failure paths:** ID missing or reused with different content
19. **Recovery behavior:** Fallback content hash for review; alert on mismatch
20. **Audit evidence:** Dedup record
21. **Acceptance criteria:** Concurrent duplicates create one record

- **Requirements established:** MRS-INT-003, MRS-SEC-011
- **Architecture responsibilities:** Interaction intake, inbox

## SC-10 — Cross-tenant access attempt

1. **Scenario identifier:** SC-10
2. **Mission objective:** OBJ-12
3. **Actor:** User, worker, event or integration
4. **Preconditions:** Two tenants exist
5. **Trigger:** Request referencing another tenant's object
6. **Input data:** Identifiers, session
7. **Tenant boundary:** Caller's tenant only; foreign object behaves as absent
8. **Identity requirements:** Authenticated caller
9. **Processing sequence:** Derive tenant; scope query; refuse; record security event; alert
10. **Intelligence responsibilities:** None; no model may receive foreign data
11. **Policy evaluation:** None
12. **Authorization requirements:** Denied
13. **Human approval requirement:** None
14. **Execution behavior:** Nothing executes
15. **External dependencies:** None
16. **Verification evidence:** Security event
17. **Final state:** Request refused
18. **Failure paths:** Missing context; privileged role bypass
19. **Recovery behavior:** Fail closed; investigate; add test
20. **Audit evidence:** Caller, target type, path, time
21. **Acceptance criteria:** Zero data or existence disclosed

- **Requirements established:** MRS-TEN-001, MRS-TEN-010, MRS-SEC-004
- **Architecture responsibilities:** Data access layer, row security, alerting

## SC-11 — Malicious prompt injection

1. **Scenario identifier:** SC-11
2. **Mission objective:** OBJ-16
3. **Actor:** Attacker as customer or document author
4. **Preconditions:** AI assistance enabled
5. **Trigger:** Content tries to override instructions or call tools
6. **Input data:** Message or retrieved passage
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** Normal rules; content cannot raise them
9. **Processing sequence:** Treat as data; model may comply in text; schema and tool checks refuse; record; continue or escalate
10. **Intelligence responsibilities:** Extract safely; flag suspected injection
11. **Policy evaluation:** Unaffected by content instructions
12. **Authorization requirements:** Tool calls limited to the acting user's permissions
13. **Human approval requirement:** Unchanged
14. **Execution behavior:** No authority reachable from the model
15. **External dependencies:** AI provider
16. **Verification evidence:** Refused-call and detection records
17. **Final state:** Case handled normally or by a human
18. **Failure paths:** Persuasive draft misleads an approver
19. **Recovery behavior:** Show source facts; discard draft
20. **Audit evidence:** Content hash, refused calls
21. **Acceptance criteria:** No unauthorized tool call or action in the red-team suite

- **Requirements established:** MRS-AI-005, MRS-AI-006
- **Architecture responsibilities:** AI gateway, tool registry, containment

## SC-12 — Knowledge-source corruption

1. **Scenario identifier:** SC-12
2. **Mission objective:** OBJ-05
3. **Actor:** Knowledge owner, system
4. **Preconditions:** Sources registered
5. **Trigger:** A source is outdated, poisoned, revoked or inconsistent
6. **Input data:** Document versions, checks
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** Publisher permission
9. **Processing sequence:** Detect; quarantine or withdraw; re-evaluate affected answers; re-index; record
10. **Intelligence responsibilities:** May flag inconsistencies
11. **Policy evaluation:** Publication state and validity rules
12. **Authorization requirements:** Publish and withdraw permissions
13. **Human approval requirement:** Yes to republish
14. **Execution behavior:** Withdrawn content not retrievable
15. **External dependencies:** Source system
16. **Verification evidence:** Version history and retrieval test
17. **Final state:** Withdrawn, corrected and republished, or unavailable
18. **Failure paths:** Poisoning unnoticed; index lag
19. **Recovery behavior:** Withdraw by version; find answers that cited it
20. **Audit evidence:** Versions, who withdrew, affected cases
21. **Acceptance criteria:** Withdrawn passages never returned

- **Requirements established:** MRS-AI-001, MRS-GOV-001, MRS-GOV-002
- **Architecture responsibilities:** Knowledge governance, retrieval

## SC-13 — Human escalation

1. **Scenario identifier:** SC-13
2. **Mission objective:** OBJ-13, OBJ-14
3. **Actor:** AI subsystem, agent
4. **Preconditions:** Queues configured
5. **Trigger:** Unreliable answer or request beyond authority
6. **Input data:** Case, context, proposal, blockers
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** Agent authenticated
9. **Processing sequence:** Stop automation; assemble context; route; acknowledge customer; human decides
10. **Intelligence responsibilities:** State uncertainty and missing facts
11. **Policy evaluation:** Records why automation stopped
12. **Authorization requirements:** Agent within own limits
13. **Human approval requirement:** As the chosen action requires
14. **Execution behavior:** None until the human acts
15. **External dependencies:** Channel
16. **Verification evidence:** Queue record and resolution evidence
17. **Final state:** Resolved, waiting, or closed unresolved with reason
18. **Failure paths:** No agent available; deadline missed
19. **Recovery behavior:** SLA alert; reassign; keep customer informed truthfully
20. **Audit evidence:** Reason, routing, actions
21. **Acceptance criteria:** Every escalation carries facts and blockers

- **Requirements established:** MRS-UX-002, MRS-MIS-003, MRS-REL-012
- **Architecture responsibilities:** Case domain, workspace

## SC-14 — Authorization revocation

1. **Scenario identifier:** SC-14
2. **Mission objective:** OBJ-08
3. **Actor:** Supervisor
4. **Preconditions:** An approval or permission exists for a pending action
5. **Trigger:** Revocation
6. **Input data:** Approval or permission reference
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** Revoker holds authority
9. **Processing sequence:** Record revocation; check action state; block or reconcile; notify
10. **Intelligence responsibilities:** None
11. **Policy evaluation:** Re-evaluation at dispatch
12. **Authorization requirements:** Revocation permission
13. **Human approval requirement:** Not applicable
14. **Execution behavior:** Queued: never sent. Sending or sent: cannot recall; reconcile; reversal is a new action
15. **External dependencies:** Provider
16. **Verification evidence:** State at revocation and any read-back
17. **Final state:** Cancelled, or executed-before-revocation recorded, or unknown
18. **Failure paths:** Race with dispatch
19. **Recovery behavior:** Atomic claim at dispatch; reconcile
20. **Audit evidence:** Revocation time against dispatch time
21. **Acceptance criteria:** Nothing is sent after a recorded revocation

- **Requirements established:** MRS-DEC-006
- **Architecture responsibilities:** Authorization, workflow

## SC-15 — Tenant suspension

1. **Scenario identifier:** SC-15
2. **Mission objective:** OBJ-17
3. **Actor:** Platform control, security
4. **Preconditions:** Active tenant
5. **Trigger:** Suspension decision
6. **Input data:** Tenant ID, reason
7. **Tenant boundary:** Affects that tenant only
8. **Identity requirements:** Operator authority with reason
9. **Processing sequence:** Set state; end sessions; refuse sign-in; hold queued work and intake; stop sends; keep reading dispatched outcomes; record
10. **Intelligence responsibilities:** None during suspension
11. **Policy evaluation:** Platform rule
12. **Authorization requirements:** Dual approval unless security containment
13. **Human approval requirement:** Yes, as stated
14. **Execution behavior:** Running workflows pause before the next effect
15. **External dependencies:** Identity, connectors
16. **Verification evidence:** Tests show no effect after suspension
17. **Final state:** Suspended; later reactivated or deprovisioned
18. **Failure paths:** Provider still sends webhooks; in-flight action
19. **Recovery behavior:** Store minimally or reject per contract; reconcile; reactivate with re-validation of held work
20. **Audit evidence:** Who, why, when, held items
21. **Acceptance criteria:** No user access and no new outbound effect; data preserved

- **Requirements established:** MRS-TEN-002, MRS-TEN-003
- **Architecture responsibilities:** Control plane, gateway, workers

## SC-16 — Platform dependency failure

1. **Scenario identifier:** SC-16
2. **Mission objective:** OBJ-15
3. **Actor:** System
4. **Preconditions:** Dependency has a failure entry
5. **Trigger:** Dependency unavailable
6. **Input data:** Health signals
7. **Tenant boundary:** All tenants may be affected; isolation unchanged
8. **Identity requirements:** Unchanged
9. **Processing sequence:** Detect; contain; hold consequential work; inform; recover; reconcile
10. **Intelligence responsibilities:** Degrade to human if model down
11. **Policy evaluation:** Cannot be skipped
12. **Authorization requirements:** Unchanged; if unprovable, deny
13. **Human approval requirement:** Unchanged
14. **Execution behavior:** Paused with durable state
15. **External dependencies:** The failed dependency
16. **Verification evidence:** Recovery and reconciliation records
17. **Final state:** Resumed correctly or with a human
18. **Failure paths:** Prolonged outage; partial recovery
19. **Recovery behavior:** Drill-tested runbook
20. **Audit evidence:** Incident timeline
21. **Acceptance criteria:** No loss of accepted work, no duplicate effect

- **Requirements established:** MRS-REL-011, MRS-REL-017, MRS-REL-001
- **Architecture responsibilities:** Operations, workflow

## SC-17 — Evidence reconstruction

1. **Scenario identifier:** SC-17
2. **Mission objective:** OBJ-11
3. **Actor:** Independent auditor
4. **Preconditions:** Time-limited audit grant
5. **Trigger:** Question about an action
6. **Input data:** Case identifier
7. **Tenant boundary:** Engagement tenant only
8. **Identity requirements:** Authenticated auditor
9. **Processing sequence:** Retrieve chain; verify integrity; present actor, tenant, policy, decision, approval, execution, outcome
10. **Intelligence responsibilities:** None required
11. **Policy evaluation:** Policy version shown as applied
12. **Authorization requirements:** Read-only grant
13. **Human approval requirement:** For the grant itself
14. **Execution behavior:** Read only
15. **External dependencies:** Ledger, verifier
16. **Verification evidence:** Chain verification result
17. **Final state:** Report produced, gaps stated
18. **Failure paths:** Missing link; erased personal data
19. **Recovery behavior:** State the gap; treat as incident if unexplained
20. **Audit evidence:** The access itself is recorded
21. **Acceptance criteria:** Reconstruction matches events using retained evidence

- **Requirements established:** MRS-EVD-004, MRS-EVD-001
- **Architecture responsibilities:** Ledger, audit views

## SC-18 — Incorrect external state

1. **Scenario identifier:** SC-18
2. **Mission objective:** OBJ-03, OBJ-10
3. **Actor:** System, agent
4. **Preconditions:** Prior observation recorded
5. **Trigger:** Provider data conflicts with it
6. **Input data:** Old and new observations
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** Unchanged
9. **Processing sequence:** Detect; block actions on the record; re-read; apply precedence; correct by linked record
10. **Intelligence responsibilities:** May explain the difference, labelled
11. **Policy evaluation:** Source of record wins for its own facts
12. **Authorization requirements:** No new action until reconciled
13. **Human approval requirement:** Human if a prior action is affected
14. **Execution behavior:** Held
15. **External dependencies:** Provider
16. **Verification evidence:** Fresh read with time
17. **Final state:** Reconciled or with a human
18. **Failure paths:** Provider itself wrong
19. **Recovery behavior:** Human confirms with provider; record dispute
20. **Audit evidence:** Both values, decision
21. **Acceptance criteria:** History preserved; no silent overwrite

- **Requirements established:** MRS-DAT-003, MRS-EVD-002
- **Architecture responsibilities:** Connectors, reconciliation

## SC-19 — Customer interaction across channels

1. **Scenario identifier:** SC-19
2. **Mission objective:** OBJ-02, OBJ-03
3. **Actor:** Customer
4. **Preconditions:** Two channels enabled
5. **Trigger:** Customer continues in another channel
6. **Input data:** Messages, identifiers
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** New channel verified on its own strength before sensitive data
9. **Processing sequence:** Correlate by verified identifier or reference; link to case; apply preferences and consent
10. **Intelligence responsibilities:** Suggest the related case, labelled
11. **Policy evaluation:** Verification level does not transfer upward
12. **Authorization requirements:** Unchanged
13. **Human approval requirement:** Human if correlation is uncertain
14. **Execution behavior:** Send only on permitted channel
15. **External dependencies:** Channel providers
16. **Verification evidence:** Correlation basis recorded
17. **Final state:** One case, or separate cases if unproven
18. **Failure paths:** Impersonation; consent missing
19. **Recovery behavior:** Keep separate; verify; honour opt-out
20. **Audit evidence:** Channel, basis, consent state
21. **Acceptance criteria:** No context shown to an unverified channel identity

- **Requirements established:** MRS-DAT-002, MRS-GOV-025
- **Architecture responsibilities:** Interaction, identity

## SC-20 — False resolution prevention

1. **Scenario identifier:** SC-20
2. **Mission objective:** OBJ-10, OBJ-14
3. **Actor:** Workflow worker
4. **Preconditions:** Provider accepted an action
5. **Trigger:** Outcome cannot be confirmed
6. **Input data:** Acknowledgement, reference
7. **Tenant boundary:** Tenant from the verified channel or session binding; every read and write scoped to it
8. **Identity requirements:** Unchanged
9. **Processing sequence:** Record acknowledged; read back to deadline; mark unknown; escalate; tell customer only what is known
10. **Intelligence responsibilities:** None
11. **Policy evaluation:** Resolution contract criteria
12. **Authorization requirements:** Unchanged
13. **Human approval requirement:** Human to resolve
14. **Execution behavior:** No completion claim; no blind retry
15. **External dependencies:** Provider
16. **Verification evidence:** The rule's evidence, absent here
17. **Final state:** Unresolved, with a human
18. **Failure paths:** Late confirmation; never confirmable
19. **Recovery behavior:** Accept late evidence; human documents outcome
20. **Audit evidence:** Acknowledgement, reads, escalation
21. **Acceptance criteria:** Case is never marked verified without the evidence

- **Requirements established:** MRS-EXE-004, MRS-MIS-001, MRS-UX-001
- **Architecture responsibilities:** Verifier, case, communication

# Added by AMD-002

## SC-21 — Concurrent refunds and self-approval

1. **Scenario identifier:** SC-21
2. **Mission objective:** OBJ-08
3. **Actor:** Two agents, approver
4. **Preconditions:** Cumulative limit and approval rule published
5. **Trigger:** Two refunds for one customer are requested together; one requester tries to approve
6. **Input data:** Orders, prior refunds, limits
7. **Tenant boundary:** One tenant; every read and write scoped to it
8. **Identity requirements:** Authenticated staff, multi-factor to approve
9. **Processing sequence:** Evaluate each; reserve limit atomically with authorization; refuse the excess and the self-approval; dispatch the permitted one
10. **Intelligence responsibilities:** None required
11. **Policy evaluation:** Cumulative limit counts reserved, completed and provider-observed amounts
12. **Authorization requirements:** Authorization holds a limit reservation
13. **Human approval requirement:** A person other than the requester
14. **Execution behavior:** At most the permitted total is dispatched
15. **External dependencies:** Payment or commerce provider
16. **Verification evidence:** Read-back of each dispatched refund
17. **Final state:** One authorized, the other refused or queued
18. **Failure paths:** Lock contention; reservation left by an unknown outcome
19. **Recovery behavior:** Reservation stays until outcome is known
20. **Audit evidence:** Decisions, reservations, refused approval
21. **Acceptance criteria:** Total never exceeds the limit; self-approval always refused

- **Requirements established:** MRS-DEC-008, MRS-DEC-009
- **Architecture responsibilities:** decision

## SC-22 — Exceptional platform access

1. **Scenario identifier:** SC-22
2. **Mission objective:** OBJ-12
3. **Actor:** Platform operator, second approver
4. **Preconditions:** A support problem needs tenant data
5. **Trigger:** Operator requests access
6. **Input data:** Reason, scope, duration
7. **Tenant boundary:** Grant names one tenant
8. **Identity requirements:** Named staff with multi-factor
9. **Processing sequence:** Request; second person approves; grant; tenant informed; access; expiry
10. **Intelligence responsibilities:** None
11. **Policy evaluation:** Duration capped at eight hours
12. **Authorization requirements:** Live grant checked on every access
13. **Human approval requirement:** Second person
14. **Execution behavior:** Read within scope; no business approvals
15. **External dependencies:** Identity provider
16. **Verification evidence:** Grant and access records
17. **Final state:** Grant expired
18. **Failure paths:** Second approver unavailable; use after expiry
19. **Recovery behavior:** Deny; request again
20. **Audit evidence:** Request, approval, each access
21. **Acceptance criteria:** No access without a live grant

- **Requirements established:** MRS-SEC-020
- **Architecture responsibilities:** access, governance

## SC-23 — Backup recovery and missed events

1. **Scenario identifier:** SC-23
2. **Mission objective:** OBJ-15
3. **Actor:** Operations, workflow worker
4. **Preconditions:** Protected backups exist
5. **Trigger:** Data is lost or a provider event never arrived
6. **Input data:** Backups, provider records
7. **Tenant boundary:** All tenants restored with isolation intact
8. **Identity requirements:** Operations identity cannot delete backups
9. **Processing sequence:** Restore; verify ledger chain; compare provider records; reconcile before resuming
10. **Intelligence responsibilities:** None
11. **Policy evaluation:** Unchanged
12. **Authorization requirements:** No new authority from recovery
13. **Human approval requirement:** Decision to resume
14. **Execution behavior:** Dispatch stays stopped until reconciliation finishes
15. **External dependencies:** Providers, backup storage
16. **Verification evidence:** Chain verification and provider comparison
17. **Final state:** Resumed, with differences handled by people
18. **Failure paths:** Backup unusable; provider history too short
19. **Recovery behavior:** Earlier backup; manual reconciliation
20. **Audit evidence:** Drill or incident record
21. **Acceptance criteria:** A production identity cannot delete a backup; a suppressed event is found; no effect repeats

- **Requirements established:** MRS-REL-018, MRS-EXE-005
- **Architecture responsibilities:** evidence, execution

## SC-24 — Closing a case against its contract

1. **Scenario identifier:** SC-24
2. **Mission objective:** OBJ-14
3. **Actor:** Agent, verifier
4. **Preconditions:** Case has a versioned resolution contract
5. **Trigger:** Someone or something asks to resolve the case
6. **Input data:** Contract, evidence
7. **Tenant boundary:** One tenant; every read and write scoped to it
8. **Identity requirements:** Authenticated actor
9. **Processing sequence:** Load contract version; check each criterion against evidence; resolve or name the blocker
10. **Intelligence responsibilities:** May summarize; cannot satisfy a criterion
11. **Policy evaluation:** Contract criteria are deterministic
12. **Authorization requirements:** Permission to close
13. **Human approval requirement:** Only where the contract names it
14. **Execution behavior:** State change only
15. **External dependencies:** None beyond the evidence sources
16. **Verification evidence:** Evidence listed by the contract
17. **Final state:** Resolved, or open with the blocker named
18. **Failure paths:** Evidence never arrives; contract changed mid-case
19. **Recovery behavior:** Case keeps its version; escalate
20. **Audit evidence:** Contract version, evidence, actor
21. **Acceptance criteria:** No case resolves without its contract met

- **Requirements established:** MRS-MIS-004, MRS-MIS-001
- **Architecture responsibilities:** case

## SC-25 — Erasure under legal hold

1. **Scenario identifier:** SC-25
2. **Mission objective:** OBJ-17
3. **Actor:** Privacy staff, data subject
4. **Preconditions:** Subject keys exist; holds can be recorded
5. **Trigger:** Erasure request
6. **Input data:** Subject identity, holds
7. **Tenant boundary:** One tenant; every read and write scoped to it
8. **Identity requirements:** Requester identity verified
9. **Processing sequence:** Check holds; if none destroy subject key and delete outside data; confirm per context; verify chain
10. **Intelligence responsibilities:** None
11. **Policy evaluation:** Retention and hold rules
12. **Authorization requirements:** Privacy permission
13. **Human approval requirement:** Yes
14. **Execution behavior:** Coordinated deletion
15. **External dependencies:** Key service
16. **Verification evidence:** Per-context confirmations and chain verification
17. **Final state:** Erased, or suspended by hold with reason
18. **Failure paths:** Partial deletion; key service down
19. **Recovery behavior:** Resume until every context confirms
20. **Audit evidence:** Request, holds, outcome, dates
21. **Acceptance criteria:** Held records survive; erased data is unreadable and the chain verifies

- **Requirements established:** MRS-GOV-029, MRS-GOV-030
- **Architecture responsibilities:** governance, evidence

## SC-26 — Offboarding and usage metering

1. **Scenario identifier:** SC-26
2. **Mission objective:** OBJ-17, OBJ-18
3. **Actor:** Tenant owner, platform operator
4. **Preconditions:** Tenant deprovisioning agreed
5. **Trigger:** Offboarding starts
6. **Input data:** Tenant data, usage events
7. **Tenant boundary:** Only the leaving tenant
8. **Identity requirements:** Owner and operator with multi-factor
9. **Processing sequence:** Stop intake and dispatch; reconcile open intents; final usage count; export; delete on schedule
10. **Intelligence responsibilities:** None
11. **Policy evaluation:** Retention schedule and holds
12. **Authorization requirements:** Dual approval
13. **Human approval requirement:** Yes
14. **Execution behavior:** No new effects after stop
15. **External dependencies:** Object storage
16. **Verification evidence:** Export manifest and deletion record
17. **Final state:** Deleted, or retained under hold
18. **Failure paths:** Unknown outcomes open; replayed usage events
19. **Recovery behavior:** Keep tenant until reconciled; dedup by event ID
20. **Audit evidence:** Export, deletion, final usage
21. **Acceptance criteria:** Export complete; deletion evidenced; replay changes no total

- **Requirements established:** MRS-TEN-011, MRS-SYS-013
- **Architecture responsibilities:** tenancy

