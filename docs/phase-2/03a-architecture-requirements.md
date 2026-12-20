# Architecture Requirements Register

| Field | Value |
|---|---|
| Document ID | P2-D07R |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | All MRS |
| Related decisions | See 17-adrs.md |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Directive §5. One architectural requirement per approved system requirement (110). Domain and subsystem assignments are proposed.

### AR-001

- **System requirement:** MRS-AI-001
- **Architectural concern:** AD-05 Data ownership
- **Required system behavior:** The system shall return only published, in-validity knowledge that the acting user and tenant are permitted to read.
- **Affected domain:** BC-06
- **Affected subsystem:** S2 S4
- **Quality attribute:** Data ownership
- **Priority:** Critical
- **Constraint:** One owner per fact
- **Verification method:** Test
- **Acceptance criterion:** No foreign, withdrawn or expired passage returned
- **Status:** Proposed

### AR-002

- **System requirement:** MRS-AI-002
- **Architectural concern:** AD-03 AI containment
- **Required system behavior:** The system shall call AI models only through one governed gateway.
- **Affected domain:** BC-07
- **Affected subsystem:** S5 S6
- **Quality attribute:** AI containment
- **Priority:** Critical
- **Constraint:** No path from intelligence to execution
- **Verification method:** Analysis
- **Acceptance criterion:** No other module can reach a provider
- **Status:** Proposed

### AR-003

- **System requirement:** MRS-AI-003
- **Architectural concern:** AD-03 AI containment
- **Required system behavior:** The system shall reject any model output that does not satisfy its declared schema.
- **Affected domain:** BC-07
- **Affected subsystem:** S5 S6
- **Quality attribute:** AI containment
- **Priority:** Critical
- **Constraint:** No path from intelligence to execution
- **Verification method:** Test
- **Acceptance criterion:** Malformed output never reaches a consumer
- **Status:** Proposed

### AR-004

- **System requirement:** MRS-AI-004
- **Architectural concern:** AD-03 AI containment
- **Required system behavior:** The system shall record each recommendation as a proposal with its sources, model version and uncertainty.
- **Affected domain:** BC-08
- **Affected subsystem:** S5 S6
- **Quality attribute:** AI containment
- **Priority:** High
- **Constraint:** No path from intelligence to execution
- **Verification method:** Inspection
- **Acceptance criterion:** Every proposal carries the three items
- **Status:** Proposed

### AR-005

- **System requirement:** MRS-AI-005
- **Architectural concern:** AD-03 AI containment
- **Required system behavior:** The system shall not allow model output to create a permission, authorization, approval, evidence alteration or verification state.
- **Affected domain:** BC-09
- **Affected subsystem:** S5 S6
- **Quality attribute:** AI containment
- **Priority:** Critical
- **Constraint:** No path from intelligence to execution
- **Verification method:** Test
- **Acceptance criterion:** Forged model-originated commands are refused
- **Status:** Proposed

### AR-006

- **System requirement:** MRS-AI-006
- **Architectural concern:** AD-03 AI containment
- **Required system behavior:** The system shall execute only registered tools with validated arguments under the acting user's permissions.
- **Affected domain:** BC-08
- **Affected subsystem:** S5 S6
- **Quality attribute:** AI containment
- **Priority:** Critical
- **Constraint:** No path from intelligence to execution
- **Verification method:** Test
- **Acceptance criterion:** Unregistered or widened calls are refused
- **Status:** Proposed

### AR-007

- **System requirement:** MRS-AI-007
- **Architectural concern:** AD-03 AI containment
- **Required system behavior:** The system shall promote a model, prompt or tool change only after it passes approved evaluation thresholds.
- **Affected domain:** BC-08
- **Affected subsystem:** S5 S6
- **Quality attribute:** AI containment
- **Priority:** High
- **Constraint:** No path from intelligence to execution
- **Verification method:** Test
- **Acceptance criterion:** A degraded change is blocked
- **Status:** Proposed

### AR-008

- **System requirement:** MRS-AI-008
- **Architectural concern:** AD-03 AI containment
- **Required system behavior:** The system shall record intent, entities and language with their source and uncertainty, and route unsupported languages to a human.
- **Affected domain:** BC-08
- **Affected subsystem:** S5 S6
- **Quality attribute:** AI containment
- **Priority:** High
- **Constraint:** No path from intelligence to execution
- **Verification method:** Test
- **Acceptance criterion:** Approved per-intent and per-language thresholds are met; unsupported languages reach a queue
- **Status:** Proposed

### AR-009

- **System requirement:** MRS-DAT-001
- **Architectural concern:** AD-04 Customer identity integrity
- **Required system behavior:** The system shall resolve a customer only by deterministic rules on verified identifiers or an authorized human decision.
- **Affected domain:** BC-04
- **Affected subsystem:** S2
- **Quality attribute:** Customer identity integrity
- **Priority:** Critical
- **Constraint:** No probabilistic merge
- **Verification method:** Test
- **Acceptance criterion:** Zero false merges on the adversarial set
- **Status:** Proposed

### AR-010

- **System requirement:** MRS-DAT-002
- **Architectural concern:** AD-04 Customer identity integrity
- **Required system behavior:** The system shall require, before a consequential operation, customer identity verification at the level the action's policy demands.
- **Affected domain:** BC-09
- **Affected subsystem:** S2
- **Quality attribute:** Customer identity integrity
- **Priority:** Critical
- **Constraint:** No probabilistic merge
- **Verification method:** Test
- **Acceptance criterion:** Under-verified requests cannot be authorized
- **Status:** Proposed

### AR-011

- **System requirement:** MRS-DAT-003
- **Architectural concern:** AD-05 Data ownership
- **Required system behavior:** The system shall show the source and observation time of each context fact.
- **Affected domain:** BC-04
- **Affected subsystem:** S2 S4
- **Quality attribute:** Data ownership
- **Priority:** High
- **Constraint:** One owner per fact
- **Verification method:** Inspection
- **Acceptance criterion:** Every displayed fact has source and time
- **Status:** Proposed

### AR-012

- **System requirement:** MRS-DAT-010
- **Architectural concern:** AD-05 Data ownership
- **Required system behavior:** The system shall apply schema changes by reviewed migrations tested on representative data.
- **Affected domain:** Each owner
- **Affected subsystem:** S2 S4
- **Quality attribute:** Data ownership
- **Priority:** Critical
- **Constraint:** One owner per fact
- **Verification method:** Test
- **Acceptance criterion:** Migration test passes before release
- **Status:** Proposed

### AR-013

- **System requirement:** MRS-DEC-001
- **Architectural concern:** AD-02 Deterministic business authority
- **Required system behavior:** The system shall decide eligibility with versioned rules that give the same result for the same inputs.
- **Affected domain:** BC-09
- **Affected subsystem:** S7
- **Quality attribute:** Deterministic business authority
- **Priority:** Critical
- **Constraint:** No model code in the decision path
- **Verification method:** Test
- **Acceptance criterion:** Replay reproduces every decision
- **Status:** Proposed

### AR-014

- **System requirement:** MRS-DEC-002
- **Architectural concern:** AD-02 Deterministic business authority
- **Required system behavior:** The system shall use as consequential decision facts only values from a system of record, values confirmed by an authorized human, or claims the policy names with limits.
- **Affected domain:** BC-09
- **Affected subsystem:** S7
- **Quality attribute:** Deterministic business authority
- **Priority:** Critical
- **Constraint:** No model code in the decision path
- **Verification method:** Test
- **Acceptance criterion:** A model-extracted value alone cannot satisfy a rule
- **Status:** Proposed

### AR-015

- **System requirement:** MRS-DEC-003
- **Architectural concern:** AD-02 Deterministic business authority
- **Required system behavior:** The system shall deny or refer for review when a required fact is missing or rules conflict.
- **Affected domain:** BC-09
- **Affected subsystem:** S7
- **Quality attribute:** Deterministic business authority
- **Priority:** Critical
- **Constraint:** No model code in the decision path
- **Verification method:** Test
- **Acceptance criterion:** Conflicts and gaps never permit
- **Status:** Proposed

### AR-016

- **System requirement:** MRS-DEC-004
- **Architectural concern:** AD-02 Deterministic business authority
- **Required system behavior:** The system shall issue for each consequential action an authorization bound to actor, tenant, action, resource, parameters, policy version and expiry.
- **Affected domain:** BC-09
- **Affected subsystem:** S7
- **Quality attribute:** Deterministic business authority
- **Priority:** Critical
- **Constraint:** No model code in the decision path
- **Verification method:** Test
- **Acceptance criterion:** Any changed field invalidates it
- **Status:** Proposed

### AR-017

- **System requirement:** MRS-DEC-005
- **Architectural concern:** AD-02 Deterministic business authority
- **Required system behavior:** The system shall require approval by a holder of the matching authority wherever the action's risk rule demands it.
- **Affected domain:** BC-09
- **Affected subsystem:** S7
- **Quality attribute:** Deterministic business authority
- **Priority:** Critical
- **Constraint:** No model code in the decision path
- **Verification method:** Test
- **Acceptance criterion:** No dispatch without valid approval
- **Status:** Proposed

### AR-018

- **System requirement:** MRS-DEC-006
- **Architectural concern:** AD-02 Deterministic business authority
- **Required system behavior:** The system shall check authorization and approval validity again at dispatch.
- **Affected domain:** BC-09
- **Affected subsystem:** S7
- **Quality attribute:** Deterministic business authority
- **Priority:** Critical
- **Constraint:** No model code in the decision path
- **Verification method:** Test
- **Acceptance criterion:** Revoked, expired or changed-fact actions are not sent
- **Status:** Proposed

### AR-019

- **System requirement:** MRS-DEC-007
- **Architectural concern:** AD-02 Deterministic business authority
- **Required system behavior:** The system shall let authorized persons stop execution at tenant, connector, workflow and action scope.
- **Affected domain:** BC-09
- **Affected subsystem:** S7
- **Quality attribute:** Deterministic business authority
- **Priority:** Critical
- **Constraint:** No model code in the decision path
- **Verification method:** Demonstration
- **Acceptance criterion:** No new dispatch in scope after the stop is recorded
- **Status:** Proposed

### AR-020

- **System requirement:** MRS-DEC-008
- **Architectural concern:** AD-02 Deterministic business authority
- **Required system behavior:** The system shall reserve an action's amount against every applicable cumulative limit in the same atomic step that authorizes it.
- **Affected domain:** BC-09
- **Affected subsystem:** S7
- **Quality attribute:** Deterministic business authority
- **Priority:** Critical
- **Constraint:** No model code in the decision path
- **Verification method:** Test
- **Acceptance criterion:** Concurrent requests never exceed a limit
- **Status:** Proposed

### AR-021

- **System requirement:** MRS-DEC-009
- **Architectural concern:** AD-02 Deterministic business authority
- **Required system behavior:** The system shall refuse approval of a financial or account-changing action by the person who requested or prepared it.
- **Affected domain:** BC-09
- **Affected subsystem:** S7
- **Quality attribute:** Deterministic business authority
- **Priority:** Critical
- **Constraint:** No model code in the decision path
- **Verification method:** Test
- **Acceptance criterion:** Self-approval is refused on every path
- **Status:** Proposed

### AR-022

- **System requirement:** MRS-EVD-001
- **Architectural concern:** AD-08 Evidence integrity
- **Required system behavior:** The system shall record actor, tenant, inputs, policy version, decision, approval, attempt and verification for each consequential operation.
- **Affected domain:** BC-13
- **Affected subsystem:** S10
- **Quality attribute:** Evidence integrity
- **Priority:** Critical
- **Constraint:** Atomic with state
- **Verification method:** Test
- **Acceptance criterion:** Every action has the complete chain
- **Status:** Proposed

### AR-023

- **System requirement:** MRS-EVD-002
- **Architectural concern:** AD-08 Evidence integrity
- **Required system behavior:** The system shall correct evidence only by adding linked records.
- **Affected domain:** BC-13
- **Affected subsystem:** S10
- **Quality attribute:** Evidence integrity
- **Priority:** Critical
- **Constraint:** Atomic with state
- **Verification method:** Test
- **Acceptance criterion:** Update and delete fail; tampering is detected
- **Status:** Proposed

### AR-024

- **System requirement:** MRS-EVD-003
- **Architectural concern:** AD-08 Evidence integrity
- **Required system behavior:** The system shall not dispatch a consequential action when its evidence cannot be persisted.
- **Affected domain:** BC-11
- **Affected subsystem:** S10
- **Quality attribute:** Evidence integrity
- **Priority:** Critical
- **Constraint:** Atomic with state
- **Verification method:** Test
- **Acceptance criterion:** Store outage blocks dispatch
- **Status:** Proposed

### AR-025

- **System requirement:** MRS-EVD-004
- **Architectural concern:** AD-08 Evidence integrity
- **Required system behavior:** The system shall let an authorized investigator reconstruct a consequential operation from its case identifier.
- **Affected domain:** BC-13
- **Affected subsystem:** S10
- **Quality attribute:** Evidence integrity
- **Priority:** High
- **Constraint:** Atomic with state
- **Verification method:** Demonstration
- **Acceptance criterion:** Reconstruction matches the recorded events
- **Status:** Proposed

### AR-026

- **System requirement:** MRS-EXE-001
- **Architectural concern:** AD-06 Durable execution
- **Required system behavior:** The system shall persist the state of each consequential operation before and after each step.
- **Affected domain:** BC-10
- **Affected subsystem:** S8 S9
- **Quality attribute:** Durable execution
- **Priority:** Critical
- **Constraint:** At-least-once delivery
- **Verification method:** Test
- **Acceptance criterion:** Kill at any step recovers to a correct state
- **Status:** Proposed

### AR-027

- **System requirement:** MRS-EXE-002
- **Architectural concern:** AD-06 Durable execution
- **Required system behavior:** The system shall produce at most one consequential effect per business intent across retries, duplicates and re-approvals.
- **Affected domain:** BC-11
- **Affected subsystem:** S8 S9
- **Quality attribute:** Durable execution
- **Priority:** Critical
- **Constraint:** At-least-once delivery
- **Verification method:** Test
- **Acceptance criterion:** Duplicate and re-approval tests give one effect
- **Status:** Proposed

### AR-028

- **System requirement:** MRS-EXE-003
- **Architectural concern:** AD-07 External outcome verification
- **Required system behavior:** The system shall mark an action unknown when no positive evidence of success or of no effect exists.
- **Affected domain:** BC-11
- **Affected subsystem:** S9
- **Quality attribute:** External outcome verification
- **Priority:** Critical
- **Constraint:** Acknowledgement is not completion
- **Verification method:** Test
- **Acceptance criterion:** Lost responses always give unknown
- **Status:** Proposed

### AR-029

- **System requirement:** MRS-EXE-004
- **Architectural concern:** AD-07 External outcome verification
- **Required system behavior:** The system shall set verified only from a read-back or signed event defined by the action's verification rule.
- **Affected domain:** BC-11
- **Affected subsystem:** S9
- **Quality attribute:** External outcome verification
- **Priority:** Critical
- **Constraint:** Acknowledgement is not completion
- **Verification method:** Test
- **Acceptance criterion:** Accepted-but-not-applied stays unverified
- **Status:** Proposed

### AR-030

- **System requirement:** MRS-EXE-005
- **Architectural concern:** AD-06 Durable execution
- **Required system behavior:** The system shall periodically compare provider records with its own to find events that were never delivered.
- **Affected domain:** BC-11
- **Affected subsystem:** S8 S9
- **Quality attribute:** Durable execution
- **Priority:** High
- **Constraint:** At-least-once delivery
- **Verification method:** Test
- **Acceptance criterion:** A suppressed webhook is detected within the set interval
- **Status:** Proposed

### AR-031

- **System requirement:** MRS-GOV-001
- **Architectural concern:** AD-05 Data ownership
- **Required system behavior:** The system shall admit knowledge only from registered sources with a named owner and access rule.
- **Affected domain:** BC-06
- **Affected subsystem:** S2 S4
- **Quality attribute:** Data ownership
- **Priority:** High
- **Constraint:** One owner per fact
- **Verification method:** Inspection
- **Acceptance criterion:** Every document traces to a registered source
- **Status:** Proposed

### AR-032

- **System requirement:** MRS-GOV-002
- **Architectural concern:** AD-15 Maintainability
- **Required system behavior:** The system shall version policy, configuration and knowledge changes with author, approver and effective time.
- **Affected domain:** BC-15
- **Affected subsystem:** S12
- **Quality attribute:** Maintainability
- **Priority:** High
- **Constraint:** Small team
- **Verification method:** Inspection
- **Acceptance criterion:** Each live version has both names
- **Status:** Proposed

### AR-033

- **System requirement:** MRS-GOV-010
- **Architectural concern:** AD-15 Maintainability
- **Required system behavior:** The system shall have a named owner for every module.
- **Affected domain:** BC-15
- **Affected subsystem:** S12
- **Quality attribute:** Maintainability
- **Priority:** Medium
- **Constraint:** Small team
- **Verification method:** Inspection
- **Acceptance criterion:** No unowned path
- **Status:** Proposed

### AR-034

- **System requirement:** MRS-GOV-011
- **Architectural concern:** AD-15 Maintainability
- **Required system behavior:** The system shall version production configuration and allow it to be reverted.
- **Affected domain:** BC-01
- **Affected subsystem:** S12
- **Quality attribute:** Maintainability
- **Priority:** High
- **Constraint:** Small team
- **Verification method:** Demonstration
- **Acceptance criterion:** Rollback restores prior behaviour
- **Status:** Proposed

### AR-035

- **System requirement:** MRS-GOV-012
- **Architectural concern:** AD-15 Maintainability
- **Required system behavior:** The system shall have documentation updated with each change and never describing absent behaviour as present.
- **Affected domain:** BC-15
- **Affected subsystem:** S12
- **Quality attribute:** Maintainability
- **Priority:** Medium
- **Constraint:** Small team
- **Verification method:** Inspection
- **Acceptance criterion:** Release review finds no false claim
- **Status:** Proposed

### AR-036

- **System requirement:** MRS-GOV-020
- **Architectural concern:** AD-10 Privacy
- **Required system behavior:** The system shall collect and send to providers only fields a declared purpose needs.
- **Affected domain:** BC-15
- **Affected subsystem:** S10 S12
- **Quality attribute:** Privacy
- **Priority:** Critical
- **Constraint:** Jurisdictions unknown
- **Verification method:** Analysis
- **Acceptance criterion:** Field inventory maps each field to a purpose
- **Status:** Proposed

### AR-037

- **System requirement:** MRS-GOV-021
- **Architectural concern:** AD-10 Privacy
- **Required system behavior:** The system shall not use tenant data for another purpose, including model training, without recorded permission.
- **Affected domain:** BC-15
- **Affected subsystem:** S10 S12
- **Quality attribute:** Privacy
- **Priority:** Critical
- **Constraint:** Jurisdictions unknown
- **Verification method:** Inspection
- **Acceptance criterion:** Each use has a recorded basis
- **Status:** Proposed

### AR-038

- **System requirement:** MRS-GOV-022
- **Architectural concern:** AD-10 Privacy
- **Required system behavior:** The system shall permission-check access to personal data and record privileged access.
- **Affected domain:** BC-15
- **Affected subsystem:** S10 S12
- **Quality attribute:** Privacy
- **Priority:** Critical
- **Constraint:** Jurisdictions unknown
- **Verification method:** Test
- **Acceptance criterion:** Privileged reads appear in the record
- **Status:** Proposed

### AR-039

- **System requirement:** MRS-GOV-023
- **Architectural concern:** AD-10 Privacy
- **Required system behavior:** The system shall have an approved retention period for each data class before real data is collected.
- **Affected domain:** BC-15
- **Affected subsystem:** S10 S12
- **Quality attribute:** Privacy
- **Priority:** Critical
- **Constraint:** Jurisdictions unknown
- **Verification method:** Inspection
- **Acceptance criterion:** Approved schedule covers every class
- **Status:** Proposed

### AR-040

- **System requirement:** MRS-GOV-024
- **Architectural concern:** AD-10 Privacy
- **Required system behavior:** The system shall erase personal data on an authorized request without breaking evidence integrity.
- **Affected domain:** BC-15
- **Affected subsystem:** S10 S12
- **Quality attribute:** Privacy
- **Priority:** Critical
- **Constraint:** Jurisdictions unknown
- **Verification method:** Test
- **Acceptance criterion:** Erased data is unrecoverable from live stores; ledger still verifies
- **Status:** Proposed

### AR-041

- **System requirement:** MRS-GOV-025
- **Architectural concern:** AD-10 Privacy
- **Required system behavior:** The system shall check consent before acting where consent is the basis for a use or contact.
- **Affected domain:** BC-15
- **Affected subsystem:** S10 S12
- **Quality attribute:** Privacy
- **Priority:** High
- **Constraint:** Jurisdictions unknown
- **Verification method:** Test
- **Acceptance criterion:** Withdrawn consent blocks the use
- **Status:** Proposed

### AR-042

- **System requirement:** MRS-GOV-026
- **Architectural concern:** AD-10 Privacy
- **Required system behavior:** The system shall detect and redact payment card data and credentials submitted by customers before storage or model use.
- **Affected domain:** BC-15
- **Affected subsystem:** S10 S12
- **Quality attribute:** Privacy
- **Priority:** Critical
- **Constraint:** Jurisdictions unknown
- **Verification method:** Test
- **Acceptance criterion:** Seeded card numbers never persist
- **Status:** Proposed

### AR-043

- **System requirement:** MRS-GOV-027
- **Architectural concern:** AD-10 Privacy
- **Required system behavior:** The system shall record each tenant's region and add no new processing location without review.
- **Affected domain:** BC-15
- **Affected subsystem:** S10 S12
- **Quality attribute:** Privacy
- **Priority:** High
- **Constraint:** Jurisdictions unknown
- **Verification method:** Inspection
- **Acceptance criterion:** Processing map matches configuration
- **Status:** Proposed

### AR-044

- **System requirement:** MRS-GOV-028
- **Architectural concern:** AD-10 Privacy
- **Required system behavior:** The system shall record privacy requests and their fulfilment with deadlines.
- **Affected domain:** BC-15
- **Affected subsystem:** S10 S12
- **Quality attribute:** Privacy
- **Priority:** High
- **Constraint:** Jurisdictions unknown
- **Verification method:** Inspection
- **Acceptance criterion:** Each request has outcome and date
- **Status:** Proposed

### AR-045

- **System requirement:** MRS-GOV-029
- **Architectural concern:** AD-08 Evidence integrity
- **Required system behavior:** The system shall suspend retention deletion and erasure for records under a recorded legal hold.
- **Affected domain:** BC-15
- **Affected subsystem:** S10
- **Quality attribute:** Evidence integrity
- **Priority:** High
- **Constraint:** Atomic with state
- **Verification method:** Test
- **Acceptance criterion:** Held records survive scheduled and requested deletion
- **Status:** Proposed

### AR-046

- **System requirement:** MRS-GOV-030
- **Architectural concern:** AD-08 Evidence integrity
- **Required system behavior:** The system shall keep personal data out of the evidence ledger except as ciphertext under a per-subject key or as a keyed reference.
- **Affected domain:** BC-13
- **Affected subsystem:** S10
- **Quality attribute:** Evidence integrity
- **Priority:** Critical
- **Constraint:** Atomic with state
- **Verification method:** Analysis
- **Acceptance criterion:** Destroying a subject key leaves the chain verifiable and the data unreadable
- **Status:** Proposed

### AR-047

- **System requirement:** MRS-INT-001
- **Architectural concern:** AD-06 Durable execution
- **Required system behavior:** The system shall authenticate and durably store each inbound interaction before acknowledging it.
- **Affected domain:** BC-03
- **Affected subsystem:** S8 S9
- **Quality attribute:** Durable execution
- **Priority:** Critical
- **Constraint:** At-least-once delivery
- **Verification method:** Test
- **Acceptance criterion:** Crash after acknowledgement loses nothing
- **Status:** Proposed

### AR-048

- **System requirement:** MRS-INT-002
- **Architectural concern:** AD-16 Integration extensibility
- **Required system behavior:** The system shall reach external systems only through versioned connectors with per-tenant least-privilege credentials.
- **Affected domain:** BC-12
- **Affected subsystem:** S9
- **Quality attribute:** Integration extensibility
- **Priority:** Critical
- **Constraint:** No provider approved
- **Verification method:** Inspection
- **Acceptance criterion:** No direct provider call exists outside connectors
- **Status:** Proposed

### AR-049

- **System requirement:** MRS-INT-003
- **Architectural concern:** AD-06 Durable execution
- **Required system behavior:** The system shall process each provider message once per tenant and source.
- **Affected domain:** BC-03
- **Affected subsystem:** S8 S9
- **Quality attribute:** Durable execution
- **Priority:** Critical
- **Constraint:** At-least-once delivery
- **Verification method:** Test
- **Acceptance criterion:** Redelivery creates no second case or action
- **Status:** Proposed

### AR-050

- **System requirement:** MRS-INT-010
- **Architectural concern:** AD-16 Integration extensibility
- **Required system behavior:** The system shall limit outbound calls to an allow-list of destinations.
- **Affected domain:** BC-12
- **Affected subsystem:** S9
- **Quality attribute:** Integration extensibility
- **Priority:** High
- **Constraint:** No provider approved
- **Verification method:** Test
- **Acceptance criterion:** Internal and unlisted addresses are blocked
- **Status:** Proposed

### AR-051

- **System requirement:** MRS-MIS-001
- **Architectural concern:** AD-07 External outcome verification
- **Required system behavior:** MilesResolve shall record a case as resolved only when the acceptance criteria of its resolution contract are met by recorded evidence.
- **Affected domain:** BC-05
- **Affected subsystem:** S9
- **Quality attribute:** External outcome verification
- **Priority:** Critical
- **Constraint:** Acknowledgement is not completion
- **Verification method:** Test
- **Acceptance criterion:** No path sets resolved without all criteria met
- **Status:** Proposed

### AR-052

- **System requirement:** MRS-MIS-002
- **Architectural concern:** AD-02 Deterministic business authority
- **Required system behavior:** MilesResolve shall perform a consequential operation only within an authority granted by policy and, where required, a human.
- **Affected domain:** BC-09
- **Affected subsystem:** S7
- **Quality attribute:** Deterministic business authority
- **Priority:** Critical
- **Constraint:** No model code in the decision path
- **Verification method:** Test
- **Acceptance criterion:** Zero actions without a valid authorization record
- **Status:** Proposed

### AR-053

- **System requirement:** MRS-MIS-003
- **Architectural concern:** AD-07 External outcome verification
- **Required system behavior:** MilesResolve shall record what it cannot establish as unresolved with the missing item named.
- **Affected domain:** BC-05
- **Affected subsystem:** S9
- **Quality attribute:** External outcome verification
- **Priority:** High
- **Constraint:** Acknowledgement is not completion
- **Verification method:** Test
- **Acceptance criterion:** Every unresolved case names its blocker
- **Status:** Proposed

### AR-054

- **System requirement:** MRS-MIS-004
- **Architectural concern:** AD-07 External outcome verification
- **Required system behavior:** The system shall attach to each case a versioned resolution contract that states its acceptance criteria and required evidence.
- **Affected domain:** BC-05
- **Affected subsystem:** S9
- **Quality attribute:** External outcome verification
- **Priority:** Critical
- **Constraint:** Acknowledgement is not completion
- **Verification method:** Test
- **Acceptance criterion:** No case can be resolved without a contract version
- **Status:** Proposed

### AR-055

- **System requirement:** MRS-OPS-010
- **Architectural concern:** AD-14 Performance
- **Required system behavior:** The system shall measure time from receipt to durable storage at p50, p95 and p99 per channel.
- **Affected domain:** Platform capability
- **Affected subsystem:** S12
- **Quality attribute:** Performance
- **Priority:** Medium
- **Constraint:** No targets without baselines
- **Verification method:** Demonstration
- **Acceptance criterion:** Percentiles reported; target approved after baseline
- **Status:** Proposed

### AR-056

- **System requirement:** MRS-OPS-011
- **Architectural concern:** AD-14 Performance
- **Required system behavior:** The system shall measure API response time at p50, p95 and p99 per route.
- **Affected domain:** Platform capability
- **Affected subsystem:** S12
- **Quality attribute:** Performance
- **Priority:** Medium
- **Constraint:** No targets without baselines
- **Verification method:** Demonstration
- **Acceptance criterion:** Percentiles reported; target approved
- **Status:** Proposed

### AR-057

- **System requirement:** MRS-OPS-012
- **Architectural concern:** AD-14 Performance
- **Required system behavior:** The system shall measure customer-context retrieval time at p50, p95 and p99.
- **Affected domain:** Platform capability
- **Affected subsystem:** S12
- **Quality attribute:** Performance
- **Priority:** Medium
- **Constraint:** No targets without baselines
- **Verification method:** Demonstration
- **Acceptance criterion:** Percentiles reported; target approved
- **Status:** Proposed

### AR-058

- **System requirement:** MRS-OPS-013
- **Architectural concern:** AD-14 Performance
- **Required system behavior:** The system shall measure knowledge retrieval time together with recall at a stated corpus size.
- **Affected domain:** Platform capability
- **Affected subsystem:** S12
- **Quality attribute:** Performance
- **Priority:** Medium
- **Constraint:** No targets without baselines
- **Verification method:** Demonstration
- **Acceptance criterion:** Both are reported together
- **Status:** Proposed

### AR-059

- **System requirement:** MRS-OPS-014
- **Architectural concern:** AD-14 Performance
- **Required system behavior:** The system shall measure at p95 and p99 the delay between a step becoming ready and starting.
- **Affected domain:** Platform capability
- **Affected subsystem:** S12
- **Quality attribute:** Performance
- **Priority:** Medium
- **Constraint:** No targets without baselines
- **Verification method:** Demonstration
- **Acceptance criterion:** Percentiles reported; target approved
- **Status:** Proposed

### AR-060

- **System requirement:** MRS-OPS-015
- **Architectural concern:** AD-14 Performance
- **Required system behavior:** The system shall serve reporting queries, measured at p95, without degrading transaction processing.
- **Affected domain:** BC-14
- **Affected subsystem:** S12
- **Quality attribute:** Performance
- **Priority:** Medium
- **Constraint:** No targets without baselines
- **Verification method:** Test
- **Acceptance criterion:** Load test shows no breach of transaction targets
- **Status:** Proposed

### AR-061

- **System requirement:** MRS-OPS-016
- **Architectural concern:** AD-17 Operational observability
- **Required system behavior:** The system shall link each production alert to a runbook and an owner.
- **Affected domain:** Platform capability
- **Affected subsystem:** S11 S12
- **Quality attribute:** Operational observability
- **Priority:** High
- **Constraint:** Telemetry holds no secrets
- **Verification method:** Inspection
- **Acceptance criterion:** No alert lacks either
- **Status:** Proposed

### AR-062

- **System requirement:** MRS-OPS-020
- **Architectural concern:** AD-17 Operational observability
- **Required system behavior:** The system shall trace every interaction by correlation identifier through processing, workflow and external calls.
- **Affected domain:** Platform capability
- **Affected subsystem:** S11 S12
- **Quality attribute:** Operational observability
- **Priority:** High
- **Constraint:** Telemetry holds no secrets
- **Verification method:** Test
- **Acceptance criterion:** A sample case yields a complete trace
- **Status:** Proposed

### AR-063

- **System requirement:** MRS-OPS-021
- **Architectural concern:** AD-17 Operational observability
- **Required system behavior:** The system shall emit tenant-tagged telemetry for workflow, policy, AI calls, integrations, authorization results, verification, failures and security events.
- **Affected domain:** Platform capability
- **Affected subsystem:** S11 S12
- **Quality attribute:** Operational observability
- **Priority:** High
- **Constraint:** Telemetry holds no secrets
- **Verification method:** Test
- **Acceptance criterion:** Each listed category emits a tested signal
- **Status:** Proposed

### AR-064

- **System requirement:** MRS-REL-001
- **Architectural concern:** AD-06 Durable execution
- **Required system behavior:** The system shall reconcile dispatched actions with external state after a failure or restore before resuming their workflows.
- **Affected domain:** BC-10
- **Affected subsystem:** S8 S9
- **Quality attribute:** Durable execution
- **Priority:** Critical
- **Constraint:** At-least-once delivery
- **Verification method:** Demonstration
- **Acceptance criterion:** Restore drill repeats no action
- **Status:** Proposed

### AR-065

- **System requirement:** MRS-REL-010
- **Architectural concern:** AD-11 Availability
- **Required system behavior:** The system shall have an approved availability objective and measurement for each critical user journey before pilot.
- **Affected domain:** Platform capability
- **Affected subsystem:** S12
- **Quality attribute:** Availability
- **Priority:** High
- **Constraint:** Single region
- **Verification method:** Inspection
- **Acceptance criterion:** Objective, indicator and window approved
- **Status:** Proposed

### AR-066

- **System requirement:** MRS-REL-011
- **Architectural concern:** AD-11 Availability
- **Required system behavior:** The system shall continue unrelated processing when one connector, model provider or tenant workload fails.
- **Affected domain:** Platform capability
- **Affected subsystem:** S12
- **Quality attribute:** Availability
- **Priority:** High
- **Constraint:** Single region
- **Verification method:** Test
- **Acceptance criterion:** Injected fault leaves others working
- **Status:** Proposed

### AR-067

- **System requirement:** MRS-REL-012
- **Architectural concern:** AD-06 Durable execution
- **Required system behavior:** The system shall raise an alert when work exceeds its state's maximum age.
- **Affected domain:** BC-10
- **Affected subsystem:** S8 S9
- **Quality attribute:** Durable execution
- **Priority:** Critical
- **Constraint:** At-least-once delivery
- **Verification method:** Test
- **Acceptance criterion:** Each stuck state is flagged
- **Status:** Proposed

### AR-068

- **System requirement:** MRS-REL-013
- **Architectural concern:** AD-12 Recoverability
- **Required system behavior:** The system shall meet approved recovery time and recovery point objectives in exercised drills.
- **Affected domain:** Platform capability
- **Affected subsystem:** S12
- **Quality attribute:** Recoverability
- **Priority:** Critical
- **Constraint:** Objectives not yet set
- **Verification method:** Demonstration
- **Acceptance criterion:** Timed drill within objectives
- **Status:** Proposed

### AR-069

- **System requirement:** MRS-REL-014
- **Architectural concern:** AD-06 Durable execution
- **Required system behavior:** The system shall bound retries with backoff and apply them to effects only under MRS-EXE-002.
- **Affected domain:** BC-10
- **Affected subsystem:** S8 S9
- **Quality attribute:** Durable execution
- **Priority:** Critical
- **Constraint:** At-least-once delivery
- **Verification method:** Test
- **Acceptance criterion:** Retry limits hold under fault
- **Status:** Proposed

### AR-070

- **System requirement:** MRS-REL-015
- **Architectural concern:** AD-12 Recoverability
- **Required system behavior:** The system shall keep committed authoritative data and evidence through loss of one storage instance.
- **Affected domain:** Platform capability
- **Affected subsystem:** S12
- **Quality attribute:** Recoverability
- **Priority:** Critical
- **Constraint:** Objectives not yet set
- **Verification method:** Demonstration
- **Acceptance criterion:** Failover keeps committed records
- **Status:** Proposed

### AR-071

- **System requirement:** MRS-REL-016
- **Architectural concern:** AD-06 Durable execution
- **Required system behavior:** The system shall continue running workflows correctly across restarts and definition changes.
- **Affected domain:** BC-10
- **Affected subsystem:** S8 S9
- **Quality attribute:** Durable execution
- **Priority:** High
- **Constraint:** At-least-once delivery
- **Verification method:** Test
- **Acceptance criterion:** In-flight instances complete after deployment
- **Status:** Proposed

### AR-072

- **System requirement:** MRS-REL-017
- **Architectural concern:** AD-11 Availability
- **Required system behavior:** The system shall apply a timeout and a defined degraded behaviour to every external dependency.
- **Affected domain:** Platform capability
- **Affected subsystem:** S12
- **Quality attribute:** Availability
- **Priority:** Critical
- **Constraint:** Single region
- **Verification method:** Analysis
- **Acceptance criterion:** Each dependency is in the failure table with a test
- **Status:** Proposed

### AR-073

- **System requirement:** MRS-REL-018
- **Architectural concern:** AD-12 Recoverability
- **Required system behavior:** The system shall back up authoritative data and evidence to storage that production credentials cannot delete.
- **Affected domain:** Platform capability
- **Affected subsystem:** S12
- **Quality attribute:** Recoverability
- **Priority:** Critical
- **Constraint:** Objectives not yet set
- **Verification method:** Test
- **Acceptance criterion:** A production identity cannot delete a backup; restore succeeds
- **Status:** Proposed

### AR-074

- **System requirement:** MRS-SEC-001
- **Architectural concern:** AD-09 Security
- **Required system behavior:** The system shall assign each human and workload a unique identity that is not shared.
- **Affected domain:** BC-02
- **Affected subsystem:** S12
- **Quality attribute:** Security
- **Priority:** Critical
- **Constraint:** Deny by default
- **Verification method:** Inspection
- **Acceptance criterion:** No shared account or credential exists
- **Status:** Proposed

### AR-075

- **System requirement:** MRS-SEC-002
- **Architectural concern:** AD-09 Security
- **Required system behavior:** The system shall authenticate every user and workload before any non-public operation.
- **Affected domain:** BC-02
- **Affected subsystem:** S12
- **Quality attribute:** Security
- **Priority:** Critical
- **Constraint:** Deny by default
- **Verification method:** Test
- **Acceptance criterion:** Unauthenticated calls to protected routes are refused
- **Status:** Proposed

### AR-076

- **System requirement:** MRS-SEC-003
- **Architectural concern:** AD-09 Security
- **Required system behavior:** The system shall deny every operation for which no permission is explicitly granted.
- **Affected domain:** BC-09
- **Affected subsystem:** S12
- **Quality attribute:** Security
- **Priority:** Critical
- **Constraint:** Deny by default
- **Verification method:** Test
- **Acceptance criterion:** A route or job without a declared permission fails CI
- **Status:** Proposed

### AR-077

- **System requirement:** MRS-SEC-004
- **Architectural concern:** AD-09 Security
- **Required system behavior:** The system shall detect, record and alert on defined security events, including refused cross-tenant access.
- **Affected domain:** BC-15
- **Affected subsystem:** S12
- **Quality attribute:** Security
- **Priority:** High
- **Constraint:** Deny by default
- **Verification method:** Demonstration
- **Acceptance criterion:** Each seeded event raises its alert
- **Status:** Proposed

### AR-078

- **System requirement:** MRS-SEC-010
- **Architectural concern:** AD-09 Security
- **Required system behavior:** The system shall encrypt tenant data in transit and at rest.
- **Affected domain:** Platform security
- **Affected subsystem:** S12
- **Quality attribute:** Security
- **Priority:** Critical
- **Constraint:** Deny by default
- **Verification method:** Inspection
- **Acceptance criterion:** No unencrypted transport or store
- **Status:** Proposed

### AR-079

- **System requirement:** MRS-SEC-011
- **Architectural concern:** AD-09 Security
- **Required system behavior:** The system shall reject inbound provider data that fails authenticity verification.
- **Affected domain:** BC-03
- **Affected subsystem:** S12
- **Quality attribute:** Security
- **Priority:** Critical
- **Constraint:** Deny by default
- **Verification method:** Test
- **Acceptance criterion:** Forged and replayed messages are refused
- **Status:** Proposed

### AR-080

- **System requirement:** MRS-SEC-012
- **Architectural concern:** AD-09 Security
- **Required system behavior:** The system shall require multi-factor authentication for privileged and approving users.
- **Affected domain:** BC-02
- **Affected subsystem:** S12
- **Quality attribute:** Security
- **Priority:** Critical
- **Constraint:** Deny by default
- **Verification method:** Test
- **Acceptance criterion:** Privileged sign-in without a second factor fails
- **Status:** Proposed

### AR-081

- **System requirement:** MRS-SEC-013
- **Architectural concern:** AD-02 Deterministic business authority
- **Required system behavior:** The system shall have every allowed and denied combination of its permission matrix tested.
- **Affected domain:** BC-09
- **Affected subsystem:** S7
- **Quality attribute:** Deterministic business authority
- **Priority:** Critical
- **Constraint:** No model code in the decision path
- **Verification method:** Test
- **Acceptance criterion:** All matrix cases pass in CI
- **Status:** Proposed

### AR-082

- **System requirement:** MRS-SEC-014
- **Architectural concern:** AD-09 Security
- **Required system behavior:** The system shall grant each process and connector only the permissions its declared operations need.
- **Affected domain:** Platform security
- **Affected subsystem:** S12
- **Quality attribute:** Security
- **Priority:** Critical
- **Constraint:** Deny by default
- **Verification method:** Analysis
- **Acceptance criterion:** Permission review finds no unused grant
- **Status:** Proposed

### AR-083

- **System requirement:** MRS-SEC-015
- **Architectural concern:** AD-09 Security
- **Required system behavior:** The system shall hold secrets in a managed secret store and never in source, logs or prompts.
- **Affected domain:** Platform security
- **Affected subsystem:** S12
- **Quality attribute:** Security
- **Priority:** Critical
- **Constraint:** Deny by default
- **Verification method:** Analysis
- **Acceptance criterion:** Scans of repository and logs find none
- **Status:** Proposed

### AR-084

- **System requirement:** MRS-SEC-016
- **Architectural concern:** AD-08 Evidence integrity
- **Required system behavior:** The system shall record security-relevant and administrative actions with actor, time and reason.
- **Affected domain:** BC-13
- **Affected subsystem:** S10
- **Quality attribute:** Evidence integrity
- **Priority:** High
- **Constraint:** Atomic with state
- **Verification method:** Test
- **Acceptance criterion:** Each such action has a record
- **Status:** Proposed

### AR-085

- **System requirement:** MRS-SEC-017
- **Architectural concern:** AD-09 Security
- **Required system behavior:** The system shall enforce per-tenant and per-actor rate and budget limits.
- **Affected domain:** BC-01
- **Affected subsystem:** S12
- **Quality attribute:** Security
- **Priority:** High
- **Constraint:** Deny by default
- **Verification method:** Test
- **Acceptance criterion:** Excess is refused while others are unaffected
- **Status:** Proposed

### AR-086

- **System requirement:** MRS-SEC-018
- **Architectural concern:** AD-09 Security
- **Required system behavior:** The system shall build only from pinned, scanned and review-admitted third-party dependencies.
- **Affected domain:** Platform security
- **Affected subsystem:** S12
- **Quality attribute:** Security
- **Priority:** High
- **Constraint:** Deny by default
- **Verification method:** Analysis
- **Acceptance criterion:** Scan gate passes; lockfiles present
- **Status:** Proposed

### AR-087

- **System requirement:** MRS-SEC-019
- **Architectural concern:** AD-10 Privacy
- **Required system behavior:** The system shall exclude secrets and unnecessary personal data from telemetry.
- **Affected domain:** Platform security
- **Affected subsystem:** S10 S12
- **Quality attribute:** Privacy
- **Priority:** Critical
- **Constraint:** Jurisdictions unknown
- **Verification method:** Test
- **Acceptance criterion:** Redaction tests pass
- **Status:** Proposed

### AR-088

- **System requirement:** MRS-SEC-020
- **Architectural concern:** AD-09 Security
- **Required system behavior:** The system shall grant platform staff access to tenant business data only through a second-person-approved, time-limited, logged grant of at most eight hours.
- **Affected domain:** BC-02
- **Affected subsystem:** S12
- **Quality attribute:** Security
- **Priority:** Critical
- **Constraint:** Deny by default
- **Verification method:** Test
- **Acceptance criterion:** Access without a live grant is refused; grants expire
- **Status:** Proposed

### AR-089

- **System requirement:** MRS-SYS-001
- **Architectural concern:** AD-05 Data ownership
- **Required system behavior:** The system shall keep messages of a conversation in attributable order with channel and direction.
- **Affected domain:** BC-03
- **Affected subsystem:** S2 S4
- **Quality attribute:** Data ownership
- **Priority:** High
- **Constraint:** One owner per fact
- **Verification method:** Test
- **Acceptance criterion:** History shows every message once with source and time
- **Status:** Proposed

### AR-090

- **System requirement:** MRS-SYS-002
- **Architectural concern:** AD-17 Operational observability
- **Required system behavior:** The system shall compute each reported metric from a registered definition over recorded events.
- **Affected domain:** BC-14
- **Affected subsystem:** S11 S12
- **Quality attribute:** Operational observability
- **Priority:** Medium
- **Constraint:** Telemetry holds no secrets
- **Verification method:** Test
- **Acceptance criterion:** Recomputation equals the report
- **Status:** Proposed

### AR-091

- **System requirement:** MRS-SYS-003
- **Architectural concern:** AD-15 Maintainability
- **Required system behavior:** The system shall allow tenant administrators to configure their tenant only within platform floors.
- **Affected domain:** BC-01
- **Affected subsystem:** S12
- **Quality attribute:** Maintainability
- **Priority:** High
- **Constraint:** Small team
- **Verification method:** Test
- **Acceptance criterion:** Attempts below a floor are refused
- **Status:** Proposed

### AR-092

- **System requirement:** MRS-SYS-010
- **Architectural concern:** AD-13 Scalability
- **Required system behavior:** The system shall have a maintained capacity model over tenants, users, concurrent agents, interactions, messages, workflows, integrations, documents, AI requests, evidence records and analytics load.
- **Affected domain:** Platform capability
- **Affected subsystem:** S12
- **Quality attribute:** Scalability
- **Priority:** High
- **Constraint:** Load unknown
- **Verification method:** Analysis
- **Acceptance criterion:** Model reviewed against measurements each release
- **Status:** Proposed

### AR-093

- **System requirement:** MRS-SYS-011
- **Architectural concern:** AD-15 Maintainability
- **Required system behavior:** The system shall allow modules to depend on one another only through published interfaces, checked in CI.
- **Affected domain:** All
- **Affected subsystem:** S12
- **Quality attribute:** Maintainability
- **Priority:** High
- **Constraint:** Small team
- **Verification method:** Analysis
- **Acceptance criterion:** A forbidden dependency fails the build
- **Status:** Proposed

### AR-094

- **System requirement:** MRS-SYS-012
- **Architectural concern:** AD-16 Integration extensibility
- **Required system behavior:** The system shall change published APIs incompatibly only under a new version.
- **Affected domain:** All
- **Affected subsystem:** S9
- **Quality attribute:** Integration extensibility
- **Priority:** High
- **Constraint:** No provider approved
- **Verification method:** Test
- **Acceptance criterion:** Contract tests block a breaking change
- **Status:** Proposed

### AR-095

- **System requirement:** MRS-SYS-013
- **Architectural concern:** AD-18 Cost governance
- **Required system behavior:** The system shall count billable usage once per source event and enforce the tenant's entitlement limits.
- **Affected domain:** BC-01
- **Affected subsystem:** S5 S12
- **Quality attribute:** Cost governance
- **Priority:** Medium
- **Constraint:** No pricing yet
- **Verification method:** Test
- **Acceptance criterion:** Replayed events do not change totals
- **Status:** Proposed

### AR-096

- **System requirement:** MRS-TEN-001
- **Architectural concern:** AD-01 Tenant isolation
- **Required system behavior:** The system shall derive the tenant of every request, job and event from authenticated server-side state or a verified integration binding.
- **Affected domain:** BC-02
- **Affected subsystem:** S12
- **Quality attribute:** Tenant isolation
- **Priority:** Critical
- **Constraint:** Server-derived tenant only
- **Verification method:** Test
- **Acceptance criterion:** A supplied tenant ID never changes scope
- **Status:** Proposed

### AR-097

- **System requirement:** MRS-TEN-002
- **Architectural concern:** AD-15 Maintainability
- **Required system behavior:** The platform shall enforce a defined state for each tenant: provisioning, active, suspended, deprovisioning, deleted.
- **Affected domain:** BC-01
- **Affected subsystem:** S12
- **Quality attribute:** Maintainability
- **Priority:** Critical
- **Constraint:** Small team
- **Verification method:** Test
- **Acceptance criterion:** Each state has tested allowed operations
- **Status:** Proposed

### AR-098

- **System requirement:** MRS-TEN-003
- **Architectural concern:** AD-01 Tenant isolation
- **Required system behavior:** The system shall block new user access and new outbound effects for a suspended tenant, including queued work.
- **Affected domain:** BC-01
- **Affected subsystem:** S12
- **Quality attribute:** Tenant isolation
- **Priority:** Critical
- **Constraint:** Server-derived tenant only
- **Verification method:** Test
- **Acceptance criterion:** No outbound effect after suspension; dispatched actions still reconciled
- **Status:** Proposed

### AR-099

- **System requirement:** MRS-TEN-010
- **Architectural concern:** AD-01 Tenant isolation
- **Required system behavior:** The system shall have an automated cross-tenant test for every data path before release.
- **Affected domain:** Platform security
- **Affected subsystem:** S12
- **Quality attribute:** Tenant isolation
- **Priority:** Critical
- **Constraint:** Server-derived tenant only
- **Verification method:** Test
- **Acceptance criterion:** A path without a test fails CI
- **Status:** Proposed

### AR-100

- **System requirement:** MRS-TEN-011
- **Architectural concern:** AD-10 Privacy
- **Required system behavior:** The system shall export a tenant's data on request and delete it on a recorded schedule after deprovisioning.
- **Affected domain:** BC-01
- **Affected subsystem:** S10 S12
- **Quality attribute:** Privacy
- **Priority:** High
- **Constraint:** Jurisdictions unknown
- **Verification method:** Demonstration
- **Acceptance criterion:** Export is complete; deletion is evidenced
- **Status:** Proposed

### AR-101

- **System requirement:** MRS-UX-001
- **Architectural concern:** AD-07 External outcome verification
- **Required system behavior:** The system shall generate statements about action outcomes from the recorded verification state.
- **Affected domain:** BC-11
- **Affected subsystem:** S9
- **Quality attribute:** External outcome verification
- **Priority:** Critical
- **Constraint:** Acknowledgement is not completion
- **Verification method:** Test
- **Acceptance criterion:** No state yields a stronger claim than recorded
- **Status:** Proposed

### AR-102

- **System requirement:** MRS-UX-002
- **Architectural concern:** AD-19 Human operational usability
- **Required system behavior:** The system shall route to a human, with facts and history, any case it cannot answer reliably or is not authorized to complete.
- **Affected domain:** BC-05
- **Affected subsystem:** S1 S7
- **Quality attribute:** Human operational usability
- **Priority:** Critical
- **Constraint:** People handle the limits of automation
- **Verification method:** Demonstration
- **Acceptance criterion:** Every refusal or uncertainty produces a queued case with context
- **Status:** Proposed

### AR-103

- **System requirement:** MRS-UX-010
- **Architectural concern:** AD-14 Performance
- **Required system behavior:** The system shall measure workspace interaction time at p75 and p95 on representative devices.
- **Affected domain:** Experience plane
- **Affected subsystem:** S12
- **Quality attribute:** Performance
- **Priority:** Medium
- **Constraint:** No targets without baselines
- **Verification method:** Demonstration
- **Acceptance criterion:** Percentiles reported; target approved
- **Status:** Proposed

### AR-104

- **System requirement:** MRS-UX-011
- **Architectural concern:** AD-19 Human operational usability
- **Required system behavior:** The system shall let agents complete core case tasks without using a path outside platform controls.
- **Affected domain:** Experience plane
- **Affected subsystem:** S1 S7
- **Quality attribute:** Human operational usability
- **Priority:** High
- **Constraint:** People handle the limits of automation
- **Verification method:** Demonstration
- **Acceptance criterion:** Usability test completes core tasks
- **Status:** Proposed

### AR-105

- **System requirement:** MRS-UX-012
- **Architectural concern:** AD-19 Human operational usability
- **Required system behavior:** The system shall show supervisors pending approvals, unknown outcomes and stuck work.
- **Affected domain:** Experience plane
- **Affected subsystem:** S1 S7
- **Quality attribute:** Human operational usability
- **Priority:** High
- **Constraint:** People handle the limits of automation
- **Verification method:** Demonstration
- **Acceptance criterion:** All three lists match the store
- **Status:** Proposed

### AR-106

- **System requirement:** MRS-UX-013
- **Architectural concern:** AD-19 Human operational usability
- **Required system behavior:** The system shall display proposed, approved, dispatched, unknown, verified and failed as distinct states.
- **Affected domain:** Experience plane
- **Affected subsystem:** S1 S7
- **Quality attribute:** Human operational usability
- **Priority:** Critical
- **Constraint:** People handle the limits of automation
- **Verification method:** Demonstration
- **Acceptance criterion:** Users identify each state correctly in testing
- **Status:** Proposed

### AR-107

- **System requirement:** MRS-UX-014
- **Architectural concern:** AD-19 Human operational usability
- **Required system behavior:** The system shall visibly distinguish AI recommendations from decisions and approved actions.
- **Affected domain:** Experience plane
- **Affected subsystem:** S1 S7
- **Quality attribute:** Human operational usability
- **Priority:** Critical
- **Constraint:** People handle the limits of automation
- **Verification method:** Inspection
- **Acceptance criterion:** Every AI item is labelled
- **Status:** Proposed

### AR-108

- **System requirement:** MRS-UX-015
- **Architectural concern:** AD-19 Human operational usability
- **Required system behavior:** The system shall meet WCAG 2.2 level AA in its human interfaces.
- **Affected domain:** Experience plane
- **Affected subsystem:** S1 S7
- **Quality attribute:** Human operational usability
- **Priority:** High
- **Constraint:** People handle the limits of automation
- **Verification method:** Analysis
- **Acceptance criterion:** Audit passes
- **Status:** Proposed

### AR-109

- **System requirement:** MRS-UX-016
- **Architectural concern:** AD-19 Human operational usability
- **Required system behavior:** The system shall state in each error what did and did not happen and the next safe step without exposing internals.
- **Affected domain:** Experience plane
- **Affected subsystem:** S1 S7
- **Quality attribute:** Human operational usability
- **Priority:** Medium
- **Constraint:** People handle the limits of automation
- **Verification method:** Demonstration
- **Acceptance criterion:** Failure scenarios show correct messages
- **Status:** Proposed

### AR-110

- **System requirement:** MRS-UX-017
- **Architectural concern:** AD-19 Human operational usability
- **Required system behavior:** The system shall let authorized users search cases, actions and evidence within their scope.
- **Affected domain:** Experience plane
- **Affected subsystem:** S1 S7
- **Quality attribute:** Human operational usability
- **Priority:** Medium
- **Constraint:** People handle the limits of automation
- **Verification method:** Demonstration
- **Acceptance criterion:** A seeded case is found by identifier and filters
- **Status:** Proposed
