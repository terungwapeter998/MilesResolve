# Functional Requirements Catalogue

| Field | Value |
|---|---|
| Document ID | P1-D20 |
| Version | 1.2 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](19-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for owner and independent review |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | MRS requirements in this document |
| Related decisions | None |
| Change history | 0.1 (2026-12-20): initial Phase 1 issue; 1.0 (2026-12-20): owner approval recorded; 1.1 (2026-12-20): AMD-001 applied; 1.2 (2026-12-20): AMD-002 |

Deliverable 20 and directive §10. 55 requirements covering all 30 minimum domains. All are **Approved**; none is implemented or verified.

## Domain coverage

| # | Domain | Requirements |
|---|---|---|
| 1 | Tenant identification | MRS-TEN-001 |
| 2 | Tenant lifecycle | MRS-TEN-002, MRS-TEN-003, MRS-TEN-011 |
| 3 | User identity | MRS-SEC-001 |
| 4 | Authentication | MRS-SEC-002 |
| 5 | Authorization | MRS-SEC-003 |
| 6 | Interaction ingestion | MRS-INT-001 |
| 7 | Conversation management | MRS-SYS-001 |
| 8 | Customer identity resolution | MRS-DAT-001, MRS-DAT-002 |
| 9 | Customer context | MRS-DAT-003 |
| 10 | Knowledge ingestion | MRS-GOV-001 |
| 11 | Knowledge retrieval | MRS-AI-001 |
| 12 | AI model access | MRS-AI-002, MRS-AI-007 |
| 13 | Structured AI outputs | MRS-AI-003, MRS-AI-006, MRS-AI-008 |
| 14 | Recommendation generation | MRS-AI-004, MRS-AI-005 |
| 15 | Deterministic policy evaluation | MRS-DEC-001, MRS-DEC-002, MRS-DEC-003 |
| 16 | Action authorization | MRS-MIS-002, MRS-DEC-004, MRS-DEC-008 |
| 17 | Human approval | MRS-DEC-005, MRS-DEC-006, MRS-DEC-009 |
| 18 | Durable workflow execution | MRS-EXE-001 |
| 19 | External integration | MRS-INT-002 |
| 20 | Idempotency and duplicate prevention | MRS-EXE-002, MRS-INT-003 |
| 21 | Outcome verification | MRS-EXE-003, MRS-EXE-004 |
| 22 | Evidence preservation | MRS-EVD-001, MRS-EVD-002, MRS-EVD-003 |
| 23 | Audit and investigation | MRS-EVD-004 |
| 24 | Customer communication | MRS-MIS-001, MRS-UX-001, MRS-MIS-004 |
| 25 | Human escalation | MRS-MIS-003, MRS-UX-002 |
| 26 | Operational analytics | MRS-SYS-002 |
| 27 | Tenant administration | MRS-SYS-003, MRS-SEC-020, MRS-SYS-013 |
| 28 | Governance | MRS-GOV-002, MRS-GOV-029 |
| 29 | Security incident handling | MRS-DEC-007, MRS-SEC-004 |
| 30 | Recovery and reconciliation | MRS-REL-001, MRS-EXE-005 |

## Catalogue

### MRS-MIS-001 — Verified resolution

- **Statement:** MilesResolve shall record a case as resolved only when the acceptance criteria of its resolution contract are met by recorded evidence.
- **Rationale:** Resolution, not reply, is the mission
- **Source:** Mission (OBJ-14, SN-1)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Case (BC-05)
- **Dependencies:** MRS-EVD-001
- **Verification method:** Test
- **Acceptance criteria:** No path sets resolved without all criteria met
- **Status:** Approved
- **Risk if unmet:** False resolution

### MRS-MIS-002 — Bounded authority

- **Statement:** MilesResolve shall perform a consequential operation only within an authority granted by policy and, where required, a human.
- **Rationale:** The platform must not surrender business authority
- **Source:** Mission (OBJ-08, SN-4)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Authorization (BC-09)
- **Dependencies:** MRS-DEC-001
- **Verification method:** Test
- **Acceptance criteria:** Zero actions without a valid authorization record
- **Status:** Approved
- **Risk if unmet:** Unauthorized loss

### MRS-MIS-003 — Explicit unresolved state

- **Statement:** MilesResolve shall record what it cannot establish as unresolved with the missing item named.
- **Rationale:** Uncertainty must stay visible
- **Source:** Mission (OBJ-14, SN-1)
- **Priority:** High
- **Category:** Functional
- **Owner:** Case (BC-05)
- **Dependencies:** MRS-MIS-001
- **Verification method:** Test
- **Acceptance criteria:** Every unresolved case names its blocker
- **Status:** Approved
- **Risk if unmet:** Hidden failure

### MRS-TEN-001 — Tenant identification

- **Statement:** The system shall derive the tenant of every request, job and event from authenticated server-side state or a verified integration binding.
- **Rationale:** Client claims are not authority
- **Source:** Operational (OBJ-12, SN-2)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Authorization (BC-09)
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** A supplied tenant ID never changes scope
- **Status:** Approved
- **Risk if unmet:** Cross-tenant exposure

### MRS-TEN-002 — Tenant lifecycle

- **Statement:** The platform shall enforce a defined state for each tenant: provisioning, active, suspended, deprovisioning, deleted.
- **Rationale:** Access must follow the commercial and legal state
- **Source:** Operational (OBJ-17, SN-8)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Platform control (BC-01)
- **Dependencies:** MRS-TEN-001
- **Verification method:** Test
- **Acceptance criteria:** Each state has tested allowed operations
- **Status:** Approved
- **Risk if unmet:** Unauthorized activity

### MRS-TEN-003 — Suspension effect

- **Statement:** The system shall block new user access and new outbound effects for a suspended tenant, including queued work.
- **Rationale:** Suspension must be effective
- **Source:** Operational (OBJ-12, SN-8)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Platform control (BC-01)
- **Dependencies:** MRS-TEN-002
- **Verification method:** Test
- **Acceptance criteria:** No outbound effect after suspension; dispatched actions still reconciled
- **Status:** Approved
- **Risk if unmet:** Unauthorized execution

### MRS-SEC-001 — User identity

- **Statement:** The system shall assign each human and workload a unique identity that is not shared.
- **Rationale:** Attribution needs identity
- **Source:** Operational (OBJ-11, SN-6)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Identity (BC-02)
- **Dependencies:** None
- **Verification method:** Inspection
- **Acceptance criteria:** No shared account or credential exists
- **Status:** Approved
- **Risk if unmet:** Unattributable action

### MRS-SEC-002 — Authentication

- **Statement:** The system shall authenticate every user and workload before any non-public operation.
- **Rationale:** Anonymous access has no accountability
- **Source:** Operational (OBJ-16, SN-2)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Identity (BC-02)
- **Dependencies:** MRS-SEC-001
- **Verification method:** Test
- **Acceptance criteria:** Unauthenticated calls to protected routes are refused
- **Status:** Approved
- **Risk if unmet:** Intrusion

### MRS-SEC-003 — Authorization

- **Statement:** The system shall deny every operation for which no permission is explicitly granted.
- **Rationale:** Deny by default limits error
- **Source:** Operational (OBJ-16, SN-2)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Authorization (BC-09)
- **Dependencies:** MRS-SEC-002
- **Verification method:** Test
- **Acceptance criteria:** A route or job without a declared permission fails CI
- **Status:** Approved
- **Risk if unmet:** Privilege escalation

### MRS-INT-001 — Interaction ingestion

- **Statement:** The system shall authenticate and durably store each inbound interaction before acknowledging it.
- **Rationale:** Lost requests are unresolved requests
- **Source:** Operational (OBJ-01, SN-1)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Interaction (BC-03)
- **Dependencies:** MRS-TEN-001
- **Verification method:** Test
- **Acceptance criteria:** Crash after acknowledgement loses nothing
- **Status:** Approved
- **Risk if unmet:** Lost interaction

### MRS-SYS-001 — Conversation management

- **Statement:** The system shall keep messages of a conversation in attributable order with channel and direction.
- **Rationale:** Context depends on history
- **Source:** Stakeholder (OBJ-03, SN-3)
- **Priority:** High
- **Category:** Functional
- **Owner:** Interaction (BC-03)
- **Dependencies:** MRS-INT-001
- **Verification method:** Test
- **Acceptance criteria:** History shows every message once with source and time
- **Status:** Approved
- **Risk if unmet:** Wrong context

### MRS-DAT-001 — Identity resolution

- **Statement:** The system shall resolve a customer only by deterministic rules on verified identifiers or an authorized human decision.
- **Rationale:** Wrong identity discloses data
- **Source:** Operational (OBJ-02, SN-2)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Identity and context (BC-04)
- **Dependencies:** MRS-TEN-001
- **Verification method:** Test
- **Acceptance criteria:** Zero false merges on the adversarial set
- **Status:** Approved
- **Risk if unmet:** Disclosure and misdirected action

### MRS-DAT-002 — Customer verification for actions

- **Statement:** The system shall require, before a consequential operation, customer identity verification at the level the action's policy demands.
- **Rationale:** A sender address is not proof
- **Source:** Operational (OBJ-02, SN-1)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Deterministic policy (BC-09)
- **Dependencies:** MRS-DAT-001
- **Verification method:** Test
- **Acceptance criteria:** Under-verified requests cannot be authorized
- **Status:** Approved
- **Risk if unmet:** Impersonation loss

### MRS-DAT-003 — Customer context

- **Statement:** The system shall show the source and observation time of each context fact.
- **Rationale:** Staleness must be judged
- **Source:** Stakeholder (OBJ-03, SN-3)
- **Priority:** High
- **Category:** Functional
- **Owner:** Identity and context (BC-04)
- **Dependencies:** MRS-DAT-001
- **Verification method:** Inspection
- **Acceptance criteria:** Every displayed fact has source and time
- **Status:** Approved
- **Risk if unmet:** Decision on stale data

### MRS-GOV-001 — Knowledge ingestion

- **Statement:** The system shall admit knowledge only from registered sources with a named owner and access rule.
- **Rationale:** Unowned content cannot be trusted
- **Source:** Operational (OBJ-05, SN-5)
- **Priority:** High
- **Category:** Functional
- **Owner:** Knowledge governance (BC-06)
- **Dependencies:** None
- **Verification method:** Inspection
- **Acceptance criteria:** Every document traces to a registered source
- **Status:** Approved
- **Risk if unmet:** Poisoned advice

### MRS-AI-001 — Knowledge retrieval

- **Statement:** The system shall return only published, in-validity knowledge that the acting user and tenant are permitted to read.
- **Rationale:** Retrieval must not widen access
- **Source:** Operational (OBJ-05, SN-2)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Knowledge governance (BC-06)
- **Dependencies:** MRS-GOV-001
- **Verification method:** Test
- **Acceptance criteria:** No foreign, withdrawn or expired passage returned
- **Status:** Approved
- **Risk if unmet:** Leak or wrong advice

### MRS-AI-002 — Model access

- **Statement:** The system shall call AI models only through one governed gateway.
- **Rationale:** One place for limits and data rules
- **Source:** Operational (OBJ-16, SN-7)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** AI containment (BC-07)
- **Dependencies:** None
- **Verification method:** Analysis
- **Acceptance criteria:** No other module can reach a provider
- **Status:** Approved
- **Risk if unmet:** Uncontrolled data flow

### MRS-AI-003 — Structured outputs

- **Statement:** The system shall reject any model output that does not satisfy its declared schema.
- **Rationale:** Free text must not drive software
- **Source:** Operational (OBJ-06, SN-7)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** AI containment (BC-07)
- **Dependencies:** MRS-AI-002
- **Verification method:** Test
- **Acceptance criteria:** Malformed output never reaches a consumer
- **Status:** Approved
- **Risk if unmet:** Corrupted state

### MRS-AI-004 — Recommendation

- **Statement:** The system shall record each recommendation as a proposal with its sources, model version and uncertainty.
- **Rationale:** Proposal and decision must differ visibly
- **Source:** Mission (OBJ-06, SN-3)
- **Priority:** High
- **Category:** Functional
- **Owner:** AI intelligence (BC-08)
- **Dependencies:** MRS-AI-003
- **Verification method:** Inspection
- **Acceptance criteria:** Every proposal carries the three items
- **Status:** Approved
- **Risk if unmet:** Mistaken for authority

### MRS-AI-005 — No AI authority

- **Statement:** The system shall not allow model output to create a permission, authorization, approval, evidence alteration or verification state.
- **Rationale:** AI is not authority
- **Source:** Mission (OBJ-07, SN-4)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Deterministic policy (BC-09)
- **Dependencies:** MRS-AI-003
- **Verification method:** Test
- **Acceptance criteria:** Forged model-originated commands are refused
- **Status:** Approved
- **Risk if unmet:** Unauthorized action

### MRS-AI-006 — Registered tools

- **Statement:** The system shall execute only registered tools with validated arguments under the acting user's permissions.
- **Rationale:** Tools are the injection target
- **Source:** Operational (OBJ-16, SN-2)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** AI containment (BC-07)
- **Dependencies:** MRS-SEC-003
- **Verification method:** Test
- **Acceptance criteria:** Unregistered or widened calls are refused
- **Status:** Approved
- **Risk if unmet:** Data exfiltration

### MRS-AI-007 — Release evaluation

- **Statement:** The system shall promote a model, prompt or tool change only after it passes approved evaluation thresholds.
- **Rationale:** Quality can silently regress
- **Source:** Operational (OBJ-06, SN-8)
- **Priority:** High
- **Category:** Functional
- **Owner:** AI intelligence (BC-08)
- **Dependencies:** MRS-AI-002
- **Verification method:** Test
- **Acceptance criteria:** A degraded change is blocked
- **Status:** Approved
- **Risk if unmet:** Wrong answers at scale

### MRS-AI-008 — Conversation understanding

- **Statement:** The system shall record intent, entities and language with their source and uncertainty, and route unsupported languages to a human.
- **Rationale:** A misread request is resolved wrongly
- **Source:** Mission (OBJ-04, SN-1)
- **Priority:** High
- **Category:** Functional
- **Owner:** AI intelligence (BC-08)
- **Dependencies:** MRS-AI-003
- **Verification method:** Test
- **Acceptance criteria:** Approved per-intent and per-language thresholds are met; unsupported languages reach a queue
- **Status:** Approved
- **Risk if unmet:** Wrong resolution

### MRS-DEC-001 — Deterministic evaluation

- **Statement:** The system shall decide eligibility with versioned rules that give the same result for the same inputs.
- **Rationale:** Decisions must be repeatable
- **Source:** Mission (OBJ-07, SN-6)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Deterministic policy (BC-09)
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** Replay reproduces every decision
- **Status:** Approved
- **Risk if unmet:** Arbitrary outcomes

### MRS-DEC-002 — Trusted decision facts

- **Statement:** The system shall use as consequential decision facts only values from a system of record, values confirmed by an authorized human, or claims the policy names with limits.
- **Rationale:** Extraction errors and injection must not move money
- **Source:** Operational (OBJ-07, SN-4)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Deterministic policy (BC-09)
- **Dependencies:** MRS-DEC-001
- **Verification method:** Test
- **Acceptance criteria:** A model-extracted value alone cannot satisfy a rule
- **Status:** Approved
- **Risk if unmet:** Manipulated eligibility

### MRS-DEC-003 — Conflict and absence

- **Statement:** The system shall deny or refer for review when a required fact is missing or rules conflict.
- **Rationale:** No guessing
- **Source:** Operational (OBJ-07, SN-4)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Deterministic policy (BC-09)
- **Dependencies:** MRS-DEC-001
- **Verification method:** Test
- **Acceptance criteria:** Conflicts and gaps never permit
- **Status:** Approved
- **Risk if unmet:** Wrong action

### MRS-DEC-004 — Action authorization

- **Statement:** The system shall issue for each consequential action an authorization bound to actor, tenant, action, resource, parameters, policy version and expiry.
- **Rationale:** Authority must be exact
- **Source:** Mission (OBJ-08, SN-4)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Authorization (BC-09)
- **Dependencies:** MRS-DEC-001
- **Verification method:** Test
- **Acceptance criteria:** Any changed field invalidates it
- **Status:** Approved
- **Risk if unmet:** Tampered execution

### MRS-DEC-005 — Human approval

- **Statement:** The system shall require approval by a holder of the matching authority wherever the action's risk rule demands it.
- **Rationale:** High impact needs a person
- **Source:** Stakeholder (OBJ-08, SN-4)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Authorization (BC-09)
- **Dependencies:** MRS-DEC-004
- **Verification method:** Test
- **Acceptance criteria:** No dispatch without valid approval
- **Status:** Approved
- **Risk if unmet:** Unapproved loss

### MRS-DEC-006 — Revocation and expiry

- **Statement:** The system shall check authorization and approval validity again at dispatch.
- **Rationale:** Conditions change while waiting
- **Source:** Operational (OBJ-08, SN-4)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Authorization (BC-09)
- **Dependencies:** MRS-DEC-005
- **Verification method:** Test
- **Acceptance criteria:** Revoked, expired or changed-fact actions are not sent
- **Status:** Approved
- **Risk if unmet:** Stale execution

### MRS-DEC-007 — Emergency stop

- **Statement:** The system shall let authorized persons stop execution at tenant, connector, workflow and action scope.
- **Rationale:** Containment must be immediate
- **Source:** Stakeholder (OBJ-15, SN-4)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Authorization (BC-09)
- **Dependencies:** MRS-DEC-006
- **Verification method:** Demonstration
- **Acceptance criteria:** No new dispatch in scope after the stop is recorded
- **Status:** Approved
- **Risk if unmet:** Uncontained harm

### MRS-EXE-001 — Durable workflow

- **Statement:** The system shall persist the state of each consequential operation before and after each step.
- **Rationale:** Crashes must not lose work
- **Source:** Operational (OBJ-09, SN-7)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Workflow authority (BC-10)
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** Kill at any step recovers to a correct state
- **Status:** Approved
- **Risk if unmet:** Lost or repeated action

### MRS-INT-002 — External integration

- **Statement:** The system shall reach external systems only through versioned connectors with per-tenant least-privilege credentials.
- **Rationale:** Containment of credential and provider risk
- **Source:** Operational (OBJ-16, SN-5)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Execution gateway (BC-11)
- **Dependencies:** MRS-TEN-001
- **Verification method:** Inspection
- **Acceptance criteria:** No direct provider call exists outside connectors
- **Status:** Approved
- **Risk if unmet:** Credential abuse

### MRS-EXE-002 — Single effect

- **Statement:** The system shall produce at most one consequential effect per business intent across retries, duplicates and re-approvals.
- **Rationale:** Duplicate money movement is loss
- **Source:** Mission (OBJ-09, SN-1)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Execution gateway (BC-11)
- **Dependencies:** MRS-EXE-001
- **Verification method:** Test
- **Acceptance criteria:** Duplicate and re-approval tests give one effect
- **Status:** Approved
- **Risk if unmet:** Duplicate refund

### MRS-INT-003 — Inbound deduplication

- **Statement:** The system shall process each provider message once per tenant and source.
- **Rationale:** Providers redeliver
- **Source:** Operational (OBJ-01, SN-1)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Interaction (BC-03)
- **Dependencies:** MRS-INT-001
- **Verification method:** Test
- **Acceptance criteria:** Redelivery creates no second case or action
- **Status:** Approved
- **Risk if unmet:** Duplicate case or action

### MRS-EXE-003 — Uncertain outcome

- **Statement:** The system shall mark an action unknown when no positive evidence of success or of no effect exists.
- **Rationale:** Honesty prevents unsafe retry
- **Source:** Mission (OBJ-10, SN-1)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Verification (BC-11)
- **Dependencies:** MRS-EXE-002
- **Verification method:** Test
- **Acceptance criteria:** Lost responses always give unknown
- **Status:** Approved
- **Risk if unmet:** Wrong retry or promise

### MRS-EXE-004 — Independent verification

- **Statement:** The system shall set verified only from a read-back or signed event defined by the action's verification rule.
- **Rationale:** Acknowledgement is not completion
- **Source:** Mission (OBJ-10, SN-1)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Verification (BC-11)
- **Dependencies:** MRS-EXE-003
- **Verification method:** Test
- **Acceptance criteria:** Accepted-but-not-applied stays unverified
- **Status:** Approved
- **Risk if unmet:** False completion

### MRS-EVD-001 — Evidence capture

- **Statement:** The system shall record actor, tenant, inputs, policy version, decision, approval, attempt and verification for each consequential operation.
- **Rationale:** Reconstruction needs all links
- **Source:** Mission (OBJ-11, SN-6)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Evidence authority (BC-13)
- **Dependencies:** MRS-SEC-001
- **Verification method:** Test
- **Acceptance criteria:** Every action has the complete chain
- **Status:** Approved
- **Risk if unmet:** Untraceable action

### MRS-EVD-002 — Append-only evidence

- **Statement:** The system shall correct evidence only by adding linked records.
- **Rationale:** History must be preserved
- **Source:** Operational (OBJ-11, SN-6)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Evidence authority (BC-13)
- **Dependencies:** MRS-EVD-001
- **Verification method:** Test
- **Acceptance criteria:** Update and delete fail; tampering is detected
- **Status:** Approved
- **Risk if unmet:** Falsified history

### MRS-EVD-003 — No evidence, no action

- **Statement:** The system shall not dispatch a consequential action when its evidence cannot be persisted.
- **Rationale:** Unrecorded effects are unacceptable
- **Source:** Operational (OBJ-11, SN-6)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Execution gateway (BC-11)
- **Dependencies:** MRS-EVD-001
- **Verification method:** Test
- **Acceptance criteria:** Store outage blocks dispatch
- **Status:** Approved
- **Risk if unmet:** Untraceable effect

### MRS-EVD-004 — Investigation

- **Statement:** The system shall let an authorized investigator reconstruct a consequential operation from its case identifier.
- **Rationale:** Audits and disputes
- **Source:** Stakeholder (OBJ-11, SN-6)
- **Priority:** High
- **Category:** Functional
- **Owner:** Evidence authority (BC-13)
- **Dependencies:** MRS-EVD-001
- **Verification method:** Demonstration
- **Acceptance criteria:** Reconstruction matches the recorded events
- **Status:** Approved
- **Risk if unmet:** Indefensible decisions

### MRS-UX-001 — Customer communication

- **Statement:** The system shall generate statements about action outcomes from the recorded verification state.
- **Rationale:** Wording must not outrun evidence
- **Source:** Mission (OBJ-10, SN-1)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Verification (BC-11)
- **Dependencies:** MRS-EXE-004
- **Verification method:** Test
- **Acceptance criteria:** No state yields a stronger claim than recorded
- **Status:** Approved
- **Risk if unmet:** False promise

### MRS-UX-002 — Human escalation

- **Statement:** The system shall route to a human, with facts and history, any case it cannot answer reliably or is not authorized to complete.
- **Rationale:** People handle the limit of automation
- **Source:** Stakeholder (OBJ-13, SN-3)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Case (BC-05)
- **Dependencies:** MRS-MIS-003
- **Verification method:** Demonstration
- **Acceptance criteria:** Every refusal or uncertainty produces a queued case with context
- **Status:** Approved
- **Risk if unmet:** Abandoned customer

### MRS-SYS-002 — Operational analytics

- **Statement:** The system shall compute each reported metric from a registered definition over recorded events.
- **Rationale:** Claims need lineage
- **Source:** Stakeholder (OBJ-18, SN-8)
- **Priority:** Medium
- **Category:** Functional
- **Owner:** Analytics (BC-14)
- **Dependencies:** MRS-EVD-001
- **Verification method:** Test
- **Acceptance criteria:** Recomputation equals the report
- **Status:** Approved
- **Risk if unmet:** Misleading decisions

### MRS-SYS-003 — Tenant administration

- **Statement:** The system shall allow tenant administrators to configure their tenant only within platform floors.
- **Rationale:** Self-service without weakening safety
- **Source:** Stakeholder (OBJ-17, SN-5)
- **Priority:** High
- **Category:** Functional
- **Owner:** Platform control (BC-01)
- **Dependencies:** MRS-SEC-003
- **Verification method:** Test
- **Acceptance criteria:** Attempts below a floor are refused
- **Status:** Approved
- **Risk if unmet:** Weakened controls

### MRS-GOV-002 — Governed change

- **Statement:** The system shall version policy, configuration and knowledge changes with author, approver and effective time.
- **Rationale:** Accountability for behaviour
- **Source:** Operational (OBJ-17, SN-8)
- **Priority:** High
- **Category:** Functional
- **Owner:** Governance (BC-15)
- **Dependencies:** None
- **Verification method:** Inspection
- **Acceptance criteria:** Each live version has both names
- **Status:** Approved
- **Risk if unmet:** Unaccountable change

### MRS-SEC-004 — Security incidents

- **Statement:** The system shall detect, record and alert on defined security events, including refused cross-tenant access.
- **Rationale:** Attacks must be seen
- **Source:** Operational (OBJ-16, SN-7)
- **Priority:** High
- **Category:** Functional
- **Owner:** Incident response (BC-15)
- **Dependencies:** MRS-SEC-003
- **Verification method:** Demonstration
- **Acceptance criteria:** Each seeded event raises its alert
- **Status:** Approved
- **Risk if unmet:** Undetected breach

### MRS-REL-001 — Recovery and reconciliation

- **Statement:** The system shall reconcile dispatched actions with external state after a failure or restore before resuming their workflows.
- **Rationale:** Restores must not replay effects
- **Source:** Operational (OBJ-15, SN-7)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Workflow authority (BC-10)
- **Dependencies:** MRS-EXE-003
- **Verification method:** Demonstration
- **Acceptance criteria:** Restore drill repeats no action
- **Status:** Approved
- **Risk if unmet:** Duplicate effects

### MRS-DEC-008 — Cumulative limits

- **Statement:** The system shall reserve an action's amount against every applicable cumulative limit in the same atomic step that authorizes it.
- **Rationale:** Concurrent refunds can each pass a limit that together they break
- **Source:** AMD-001 (OBJ-08, SN-4)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Authorization (BC-09)
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** Concurrent requests never exceed a limit
- **Status:** Approved
- **Risk if unmet:** Concurrent refunds can each pass a limit that together they break

### MRS-DEC-009 — Separation of duties

- **Statement:** The system shall refuse approval of a financial or account-changing action by the person who requested or prepared it.
- **Rationale:** One person must not be able to take money alone
- **Source:** AMD-001 (OBJ-08, SN-4)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Authorization (BC-09)
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** Self-approval is refused on every path
- **Status:** Approved
- **Risk if unmet:** One person must not be able to take money alone

### MRS-SEC-020 — Exceptional access

- **Statement:** The system shall grant platform staff access to tenant business data only through a second-person-approved, time-limited, logged grant of at most eight hours.
- **Rationale:** Approved rule P1-DEC-06 has no enforcing requirement
- **Source:** AMD-001 (OBJ-12, SN-2)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Security
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** Access without a live grant is refused; grants expire
- **Status:** Approved
- **Risk if unmet:** Approved rule P1-DEC-06 has no enforcing requirement

### MRS-EXE-005 — Missed provider events

- **Statement:** The system shall periodically compare provider records with its own to find events that were never delivered.
- **Rationale:** Webhooks can be lost or subscriptions removed
- **Source:** AMD-001 (OBJ-10, SN-7)
- **Priority:** High
- **Category:** Functional
- **Owner:** Execution gateway (BC-11)
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** A suppressed webhook is detected within the set interval
- **Status:** Approved
- **Risk if unmet:** Webhooks can be lost or subscriptions removed

### MRS-MIS-004 — Resolution contract

- **Statement:** The system shall attach to each case a versioned resolution contract that states its acceptance criteria and required evidence.
- **Rationale:** MRS-MIS-001 depends on a contract nothing requires
- **Source:** AMD-001 (OBJ-14, SN-1)
- **Priority:** Critical
- **Category:** Functional
- **Owner:** Case (BC-05)
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** No case can be resolved without a contract version
- **Status:** Approved
- **Risk if unmet:** MRS-MIS-001 depends on a contract nothing requires

### MRS-GOV-029 — Legal hold

- **Statement:** The system shall suspend retention deletion and erasure for records under a recorded legal hold.
- **Rationale:** Erasing held records can be unlawful
- **Source:** AMD-001 (OBJ-17, SN-6)
- **Priority:** High
- **Category:** Functional
- **Owner:** Privacy (BC-15)
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** Held records survive scheduled and requested deletion
- **Status:** Approved
- **Risk if unmet:** Erasing held records can be unlawful

### MRS-TEN-011 — Offboarding

- **Statement:** The system shall export a tenant's data on request and delete it on a recorded schedule after deprovisioning.
- **Rationale:** A tenant must be able to leave
- **Source:** AMD-001 (OBJ-17, SN-8)
- **Priority:** High
- **Category:** Functional
- **Owner:** Platform control (BC-01)
- **Dependencies:** None
- **Verification method:** Demonstration
- **Acceptance criteria:** Export is complete; deletion is evidenced
- **Status:** Approved
- **Risk if unmet:** A tenant must be able to leave

### MRS-SYS-013 — Usage metering

- **Statement:** The system shall count billable usage once per source event and enforce the tenant's entitlement limits.
- **Rationale:** The boundary claims metering; nothing requires it
- **Source:** AMD-001 (OBJ-18, SN-8)
- **Priority:** Medium
- **Category:** Functional
- **Owner:** Platform control (BC-01)
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** Replayed events do not change totals
- **Status:** Approved
- **Risk if unmet:** The boundary claims metering; nothing requires it
