# Non-Functional Requirements Catalogue

| Field | Value |
|---|---|
| Document ID | P1-D21 |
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

Deliverable 21 and directive §11. 55 requirements. **No numeric performance target is set**: there are no workload assumptions.

## Measurement and percentile method

- Latency is measured server-side from trusted receipt to completion, except workspace responsiveness, measured in the browser.
- Percentiles are computed from raw observations or mergeable histograms, never by averaging percentiles.
- Each report states window, sample count, tenant mix and load level. Below 100 samples, p99 is not reported.
- A target is set in four steps: instrument; collect a baseline under representative load; propose with business impact; owner approves. Until then the target is UNRESOLVED.

## Capacity modelling method

For each dimension in MRS-SYS-010 record the driver (for example interactions per tenant per day), peak factor, resource cost per unit from load tests, headroom and the first limit reached. Revisit when measurement differs from the model by more than a quarter. A maximum tenant count is not a scaling design.

## Catalogue

### MRS-SEC-010 — Confidentiality

- **Statement:** The system shall encrypt tenant data in transit and at rest.
- **Rationale:** Protect against interception and media loss
- **Source:** Operational (OBJ-16, SN-2)
- **Priority:** Critical
- **Category:** Non-functional: 11.1 Confidentiality
- **Owner:** Security
- **Dependencies:** MRS-SEC-002
- **Verification method:** Inspection
- **Acceptance criteria:** No unencrypted transport or store
- **Status:** Approved
- **Risk if unmet:** Disclosure

### MRS-SEC-011 — Integrity

- **Statement:** The system shall reject inbound provider data that fails authenticity verification.
- **Rationale:** Forgery is cheap
- **Source:** Operational (OBJ-16, SN-7)
- **Priority:** Critical
- **Category:** Non-functional: 11.1 Integrity
- **Owner:** Interaction (BC-03)
- **Dependencies:** MRS-INT-001
- **Verification method:** Test
- **Acceptance criteria:** Forged and replayed messages are refused
- **Status:** Approved
- **Risk if unmet:** Forged state

### MRS-SEC-012 — Authentication assurance

- **Statement:** The system shall require multi-factor authentication for privileged and approving users.
- **Rationale:** Approvals move money
- **Source:** Operational (OBJ-08, SN-4)
- **Priority:** Critical
- **Category:** Non-functional: 11.1 Authentication assurance
- **Owner:** Identity (BC-02)
- **Dependencies:** MRS-SEC-002
- **Verification method:** Test
- **Acceptance criteria:** Privileged sign-in without a second factor fails
- **Status:** Approved
- **Risk if unmet:** Account takeover

### MRS-SEC-013 — Authorization correctness

- **Statement:** The system shall have every allowed and denied combination of its permission matrix tested.
- **Rationale:** Matrices rot silently
- **Source:** Operational (OBJ-08, SN-2)
- **Priority:** Critical
- **Category:** Non-functional: 11.1 Authorization correctness
- **Owner:** Authorization (BC-09)
- **Dependencies:** MRS-SEC-003
- **Verification method:** Test
- **Acceptance criteria:** All matrix cases pass in CI
- **Status:** Approved
- **Risk if unmet:** Escalation

### MRS-SEC-014 — Least privilege

- **Statement:** The system shall grant each process and connector only the permissions its declared operations need.
- **Rationale:** Limits blast radius
- **Source:** Operational (OBJ-16, SN-7)
- **Priority:** Critical
- **Category:** Non-functional: 11.1 Least privilege
- **Owner:** Security
- **Dependencies:** MRS-INT-002
- **Verification method:** Analysis
- **Acceptance criteria:** Permission review finds no unused grant
- **Status:** Approved
- **Risk if unmet:** Wide compromise

### MRS-TEN-010 — Tenant isolation assurance

- **Statement:** The system shall have an automated cross-tenant test for every data path before release.
- **Rationale:** Isolation is shown, not assumed
- **Source:** Operational (OBJ-12, SN-2)
- **Priority:** Critical
- **Category:** Non-functional: 11.1 Tenant isolation
- **Owner:** Security
- **Dependencies:** MRS-TEN-001
- **Verification method:** Test
- **Acceptance criteria:** A path without a test fails CI
- **Status:** Approved
- **Risk if unmet:** Leak

### MRS-INT-010 — Secure integration

- **Statement:** The system shall limit outbound calls to an allow-list of destinations.
- **Rationale:** Stops server-side request forgery
- **Source:** Operational (OBJ-16, SN-7)
- **Priority:** High
- **Category:** Non-functional: 11.1 Secure integration
- **Owner:** Execution gateway (BC-11)
- **Dependencies:** MRS-INT-002
- **Verification method:** Test
- **Acceptance criteria:** Internal and unlisted addresses are blocked
- **Status:** Approved
- **Risk if unmet:** Pivot into infrastructure

### MRS-SEC-015 — Secrets protection

- **Statement:** The system shall hold secrets in a managed secret store and never in source, logs or prompts.
- **Rationale:** Secrets leak through text
- **Source:** Operational (OBJ-16, SN-7)
- **Priority:** Critical
- **Category:** Non-functional: 11.1 Secrets protection
- **Owner:** Security
- **Dependencies:** None
- **Verification method:** Analysis
- **Acceptance criteria:** Scans of repository and logs find none
- **Status:** Approved
- **Risk if unmet:** Credential theft

### MRS-SEC-016 — Auditability

- **Statement:** The system shall record security-relevant and administrative actions with actor, time and reason.
- **Rationale:** Accountability
- **Source:** Stakeholder (OBJ-11, SN-6)
- **Priority:** High
- **Category:** Non-functional: 11.1 Auditability
- **Owner:** Evidence authority (BC-13)
- **Dependencies:** MRS-EVD-001
- **Verification method:** Test
- **Acceptance criteria:** Each such action has a record
- **Status:** Approved
- **Risk if unmet:** Undetected abuse

### MRS-SEC-017 — Abuse resistance

- **Statement:** The system shall enforce per-tenant and per-actor rate and budget limits.
- **Rationale:** One actor must not exhaust others
- **Source:** Operational (OBJ-15, SN-7)
- **Priority:** High
- **Category:** Non-functional: 11.1 Abuse resistance
- **Owner:** Platform control (BC-01)
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** Excess is refused while others are unaffected
- **Status:** Approved
- **Risk if unmet:** Denial of service and cost

### MRS-REL-010 — Availability

- **Statement:** The system shall have an approved availability objective and measurement for each critical user journey before pilot.
- **Rationale:** No objective means no accountability
- **Source:** Stakeholder (OBJ-15, SN-8)
- **Priority:** High
- **Category:** Non-functional: 11.2 Availability
- **Owner:** Operations
- **Dependencies:** None
- **Verification method:** Inspection
- **Acceptance criteria:** Objective, indicator and window approved
- **Status:** Approved
- **Risk if unmet:** Unmanaged outages

### MRS-REL-011 — Fault isolation

- **Statement:** The system shall continue unrelated processing when one connector, model provider or tenant workload fails.
- **Rationale:** Contain faults
- **Source:** Operational (OBJ-15, SN-7)
- **Priority:** High
- **Category:** Non-functional: 11.2 Fault isolation
- **Owner:** Operations
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** Injected fault leaves others working
- **Status:** Approved
- **Risk if unmet:** Total outage

### MRS-REL-012 — Failure detection

- **Statement:** The system shall raise an alert when work exceeds its state's maximum age.
- **Rationale:** Silent stalls are failures
- **Source:** Operational (OBJ-15, SN-7)
- **Priority:** Critical
- **Category:** Non-functional: 11.2 Failure detection
- **Owner:** Workflow authority (BC-10)
- **Dependencies:** MRS-EXE-001
- **Verification method:** Test
- **Acceptance criteria:** Each stuck state is flagged
- **Status:** Approved
- **Risk if unmet:** Abandoned actions

### MRS-REL-013 — Recovery

- **Statement:** The system shall meet approved recovery time and recovery point objectives in exercised drills.
- **Rationale:** Recovery must be proven
- **Source:** Operational (OBJ-15, SN-8)
- **Priority:** Critical
- **Category:** Non-functional: 11.2 Recovery
- **Owner:** Operations
- **Dependencies:** MRS-REL-001
- **Verification method:** Demonstration
- **Acceptance criteria:** Timed drill within objectives
- **Status:** Approved
- **Risk if unmet:** Prolonged or lossy outage

### MRS-REL-014 — Retry safety

- **Statement:** The system shall bound retries with backoff and apply them to effects only under MRS-EXE-002.
- **Rationale:** Retry storms and duplicates
- **Source:** Operational (OBJ-09, SN-7)
- **Priority:** Critical
- **Category:** Non-functional: 11.2 Retry safety
- **Owner:** Workflow authority (BC-10)
- **Dependencies:** MRS-EXE-002
- **Verification method:** Test
- **Acceptance criteria:** Retry limits hold under fault
- **Status:** Approved
- **Risk if unmet:** Overload or duplicate

### MRS-REL-015 — Data durability

- **Statement:** The system shall keep committed authoritative data and evidence through loss of one storage instance.
- **Rationale:** Records are the product's proof
- **Source:** Operational (OBJ-15, SN-6)
- **Priority:** Critical
- **Category:** Non-functional: 11.2 Data durability
- **Owner:** Operations
- **Dependencies:** None
- **Verification method:** Demonstration
- **Acceptance criteria:** Failover keeps committed records
- **Status:** Approved
- **Risk if unmet:** Lost evidence

### MRS-REL-016 — Workflow recoverability

- **Statement:** The system shall continue running workflows correctly across restarts and definition changes.
- **Rationale:** Deployments must not corrupt work
- **Source:** Operational (OBJ-09, SN-7)
- **Priority:** High
- **Category:** Non-functional: 11.2 Workflow recoverability
- **Owner:** Workflow authority (BC-10)
- **Dependencies:** MRS-EXE-001
- **Verification method:** Test
- **Acceptance criteria:** In-flight instances complete after deployment
- **Status:** Approved
- **Risk if unmet:** Corrupted operations

### MRS-REL-017 — Dependency resilience

- **Statement:** The system shall apply a timeout and a defined degraded behaviour to every external dependency.
- **Rationale:** Dependencies will fail
- **Source:** Operational (OBJ-15, SN-7)
- **Priority:** Critical
- **Category:** Non-functional: 11.2 Dependency resilience
- **Owner:** Operations
- **Dependencies:** None
- **Verification method:** Analysis
- **Acceptance criteria:** Each dependency is in the failure table with a test
- **Status:** Approved
- **Risk if unmet:** Cascading failure

### MRS-OPS-010 — Ingestion latency

- **Statement:** The system shall measure time from receipt to durable storage at p50, p95 and p99 per channel.
- **Rationale:** Basis for a target
- **Source:** Operational (OBJ-01, SN-1)
- **Priority:** Medium
- **Category:** Non-functional: 11.3 Interaction-ingestion latency
- **Owner:** Operations
- **Dependencies:** MRS-INT-001
- **Verification method:** Demonstration
- **Acceptance criteria:** Percentiles reported; target approved after baseline
- **Status:** Approved
- **Risk if unmet:** Unnoticed slowness

### MRS-OPS-011 — API latency

- **Statement:** The system shall measure API response time at p50, p95 and p99 per route.
- **Rationale:** Basis for a target
- **Source:** Operational (OBJ-13, SN-3)
- **Priority:** Medium
- **Category:** Non-functional: 11.3 API response latency
- **Owner:** Operations
- **Dependencies:** None
- **Verification method:** Demonstration
- **Acceptance criteria:** Percentiles reported; target approved
- **Status:** Approved
- **Risk if unmet:** Poor service

### MRS-OPS-012 — Context latency

- **Statement:** The system shall measure customer-context retrieval time at p50, p95 and p99.
- **Rationale:** Agents wait on it
- **Source:** Stakeholder (OBJ-13, SN-3)
- **Priority:** Medium
- **Category:** Non-functional: 11.3 Customer-context retrieval latency
- **Owner:** Operations
- **Dependencies:** MRS-DAT-003
- **Verification method:** Demonstration
- **Acceptance criteria:** Percentiles reported; target approved
- **Status:** Approved
- **Risk if unmet:** Slow handling

### MRS-OPS-013 — Retrieval latency

- **Statement:** The system shall measure knowledge retrieval time together with recall at a stated corpus size.
- **Rationale:** Speed without recall misleads
- **Source:** Operational (OBJ-05, SN-3)
- **Priority:** Medium
- **Category:** Non-functional: 11.3 Knowledge-retrieval latency
- **Owner:** Operations
- **Dependencies:** MRS-AI-001
- **Verification method:** Demonstration
- **Acceptance criteria:** Both are reported together
- **Status:** Approved
- **Risk if unmet:** Silent quality loss

### MRS-OPS-014 — Scheduling latency

- **Statement:** The system shall measure at p95 and p99 the delay between a step becoming ready and starting.
- **Rationale:** Approvals must lead to action
- **Source:** Operational (OBJ-09, SN-1)
- **Priority:** Medium
- **Category:** Non-functional: 11.3 Workflow scheduling latency
- **Owner:** Operations
- **Dependencies:** MRS-EXE-001
- **Verification method:** Demonstration
- **Acceptance criteria:** Percentiles reported; target approved
- **Status:** Approved
- **Risk if unmet:** Late actions

### MRS-UX-010 — Workspace responsiveness

- **Statement:** The system shall measure workspace interaction time at p75 and p95 on representative devices.
- **Rationale:** Usability of the human control
- **Source:** Stakeholder (OBJ-13, SN-3)
- **Priority:** Medium
- **Category:** Non-functional: 11.3 Human workspace responsiveness
- **Owner:** Experience
- **Dependencies:** None
- **Verification method:** Demonstration
- **Acceptance criteria:** Percentiles reported; target approved
- **Status:** Approved
- **Risk if unmet:** Agents bypass the tool

### MRS-OPS-015 — Report performance

- **Statement:** The system shall serve reporting queries, measured at p95, without degrading transaction processing.
- **Rationale:** Analytics must not harm operations
- **Source:** Operational (OBJ-18, SN-8)
- **Priority:** Medium
- **Category:** Non-functional: 11.3 Reporting query performance
- **Owner:** Analytics (BC-14)
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** Load test shows no breach of transaction targets
- **Status:** Approved
- **Risk if unmet:** Operational slowdown

### MRS-SYS-010 — Capacity model

- **Statement:** The system shall have a maintained capacity model over tenants, users, concurrent agents, interactions, messages, workflows, integrations, documents, AI requests, evidence records and analytics load.
- **Rationale:** Scaling needs assumptions
- **Source:** Operational (OBJ-15, SN-8)
- **Priority:** High
- **Category:** Non-functional: 11.4 Scaling dimensions and capacity methodology
- **Owner:** Operations
- **Dependencies:** None
- **Verification method:** Analysis
- **Acceptance criteria:** Model reviewed against measurements each release
- **Status:** Approved
- **Risk if unmet:** Surprise limits

### MRS-SYS-011 — Modular boundaries

- **Statement:** The system shall allow modules to depend on one another only through published interfaces, checked in CI.
- **Rationale:** Changeability
- **Source:** Operational (OBJ-17, SN-7)
- **Priority:** High
- **Category:** Non-functional: 11.5 Modular boundaries
- **Owner:** Architecture
- **Dependencies:** None
- **Verification method:** Analysis
- **Acceptance criteria:** A forbidden dependency fails the build
- **Status:** Approved
- **Risk if unmet:** Erosion of authority boundaries

### MRS-GOV-010 — Code ownership

- **Statement:** The system shall have a named owner for every module.
- **Rationale:** Accountability
- **Source:** Stakeholder (OBJ-17, SN-8)
- **Priority:** Medium
- **Category:** Non-functional: 11.5 Code ownership
- **Owner:** Governance (BC-15)
- **Dependencies:** None
- **Verification method:** Inspection
- **Acceptance criteria:** No unowned path
- **Status:** Approved
- **Risk if unmet:** Unreviewed change

### MRS-SYS-012 — API stability

- **Statement:** The system shall change published APIs incompatibly only under a new version.
- **Rationale:** Consumers depend on them
- **Source:** Stakeholder (OBJ-17, SN-5)
- **Priority:** High
- **Category:** Non-functional: 11.5 API stability
- **Owner:** Architecture
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** Contract tests block a breaking change
- **Status:** Approved
- **Risk if unmet:** Broken integrations

### MRS-DAT-010 — Schema evolution

- **Statement:** The system shall apply schema changes by reviewed migrations tested on representative data.
- **Rationale:** Migrations can corrupt
- **Source:** Operational (OBJ-15, SN-7)
- **Priority:** Critical
- **Category:** Non-functional: 11.5 Schema evolution
- **Owner:** Owning domain
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** Migration test passes before release
- **Status:** Approved
- **Risk if unmet:** Data corruption

### MRS-GOV-011 — Configuration governance

- **Statement:** The system shall version production configuration and allow it to be reverted.
- **Rationale:** Configuration is behaviour
- **Source:** Operational (OBJ-17, SN-5)
- **Priority:** High
- **Category:** Non-functional: 11.5 Configuration governance
- **Owner:** Platform control (BC-01)
- **Dependencies:** MRS-GOV-002
- **Verification method:** Demonstration
- **Acceptance criteria:** Rollback restores prior behaviour
- **Status:** Approved
- **Risk if unmet:** Uncontrolled change

### MRS-SEC-018 — Dependency management

- **Statement:** The system shall build only from pinned, scanned and review-admitted third-party dependencies.
- **Rationale:** Supply chain
- **Source:** Operational (OBJ-16, SN-7)
- **Priority:** High
- **Category:** Non-functional: 11.5 Dependency management
- **Owner:** Security
- **Dependencies:** None
- **Verification method:** Analysis
- **Acceptance criteria:** Scan gate passes; lockfiles present
- **Status:** Approved
- **Risk if unmet:** Compromised build

### MRS-GOV-012 — Documentation accuracy

- **Statement:** The system shall have documentation updated with each change and never describing absent behaviour as present.
- **Rationale:** Wrong documents mislead
- **Source:** Operational (OBJ-17, SN-6)
- **Priority:** Medium
- **Category:** Non-functional: 11.5 Documentation quality
- **Owner:** Governance (BC-15)
- **Dependencies:** None
- **Verification method:** Inspection
- **Acceptance criteria:** Release review finds no false claim
- **Status:** Approved
- **Risk if unmet:** Wrong operation

### MRS-OPS-016 — Supportability

- **Statement:** The system shall link each production alert to a runbook and an owner.
- **Rationale:** Operable by someone other than the author
- **Source:** Operational (OBJ-15, SN-7)
- **Priority:** High
- **Category:** Non-functional: 11.5 Operational supportability
- **Owner:** Operations
- **Dependencies:** None
- **Verification method:** Inspection
- **Acceptance criteria:** No alert lacks either
- **Status:** Approved
- **Risk if unmet:** Slow recovery

### MRS-OPS-020 — Lifecycle tracing

- **Statement:** The system shall trace every interaction by correlation identifier through processing, workflow and external calls.
- **Rationale:** Diagnosis
- **Source:** Operational (OBJ-15, SN-7)
- **Priority:** High
- **Category:** Non-functional: 11.6 Request and interaction lifecycle
- **Owner:** Operations
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** A sample case yields a complete trace
- **Status:** Approved
- **Risk if unmet:** Undiagnosable faults

### MRS-OPS-021 — Signal coverage

- **Statement:** The system shall emit tenant-tagged telemetry for workflow, policy, AI calls, integrations, authorization results, verification, failures and security events.
- **Rationale:** Blind spots hide breaches
- **Source:** Operational (OBJ-15, SN-7)
- **Priority:** High
- **Category:** Non-functional: 11.6 Observability signal set
- **Owner:** Operations
- **Dependencies:** MRS-OPS-020
- **Verification method:** Test
- **Acceptance criteria:** Each listed category emits a tested signal
- **Status:** Approved
- **Risk if unmet:** Undetected failure

### MRS-SEC-019 — Telemetry privacy

- **Statement:** The system shall exclude secrets and unnecessary personal data from telemetry.
- **Rationale:** Logs are a leak path
- **Source:** Operational (OBJ-16, SN-2)
- **Priority:** Critical
- **Category:** Non-functional: 11.6 Telemetry protection
- **Owner:** Security
- **Dependencies:** MRS-OPS-020
- **Verification method:** Test
- **Acceptance criteria:** Redaction tests pass
- **Status:** Approved
- **Risk if unmet:** Disclosure

### MRS-UX-011 — Agent workflows

- **Statement:** The system shall let agents complete core case tasks without using a path outside platform controls.
- **Rationale:** Workarounds defeat governance
- **Source:** Stakeholder (OBJ-13, SN-3)
- **Priority:** High
- **Category:** Non-functional: 11.7 Human-agent workflows
- **Owner:** Experience
- **Dependencies:** None
- **Verification method:** Demonstration
- **Acceptance criteria:** Usability test completes core tasks
- **Status:** Approved
- **Risk if unmet:** Shadow operations

### MRS-UX-012 — Supervisor visibility

- **Statement:** The system shall show supervisors pending approvals, unknown outcomes and stuck work.
- **Rationale:** Oversight needs visibility
- **Source:** Stakeholder (OBJ-13, SN-4)
- **Priority:** High
- **Category:** Non-functional: 11.7 Supervisor visibility
- **Owner:** Experience
- **Dependencies:** MRS-REL-012
- **Verification method:** Demonstration
- **Acceptance criteria:** All three lists match the store
- **Status:** Approved
- **Risk if unmet:** Unsupervised risk

### MRS-UX-013 — Clear action status

- **Statement:** The system shall display proposed, approved, dispatched, unknown, verified and failed as distinct states.
- **Rationale:** Confusion causes errors
- **Source:** Stakeholder (OBJ-10, SN-3)
- **Priority:** Critical
- **Category:** Non-functional: 11.7 Clear action status
- **Owner:** Experience
- **Dependencies:** MRS-EXE-003
- **Verification method:** Demonstration
- **Acceptance criteria:** Users identify each state correctly in testing
- **Status:** Approved
- **Risk if unmet:** Wrong customer promise

### MRS-UX-014 — AI proposal labelling

- **Statement:** The system shall visibly distinguish AI recommendations from decisions and approved actions.
- **Rationale:** Automation bias
- **Source:** Stakeholder (OBJ-13, SN-4)
- **Priority:** Critical
- **Category:** Non-functional: 11.7 Recommendation distinction
- **Owner:** Experience
- **Dependencies:** MRS-AI-004
- **Verification method:** Inspection
- **Acceptance criteria:** Every AI item is labelled
- **Status:** Approved
- **Risk if unmet:** Rubber-stamp approval

### MRS-UX-015 — Accessibility

- **Statement:** The system shall meet WCAG 2.2 level AA in its human interfaces.
- **Rationale:** People must be able to work
- **Source:** Stakeholder (OBJ-13, SN-3)
- **Priority:** High
- **Category:** Non-functional: 11.7 Accessible interaction
- **Owner:** Experience
- **Dependencies:** None
- **Verification method:** Analysis
- **Acceptance criteria:** Audit passes
- **Status:** Approved
- **Risk if unmet:** Excluded users

### MRS-UX-016 — Error communication

- **Statement:** The system shall state in each error what did and did not happen and the next safe step without exposing internals.
- **Rationale:** Safe recovery by people
- **Source:** Stakeholder (OBJ-13, SN-3)
- **Priority:** Medium
- **Category:** Non-functional: 11.7 Error communication
- **Owner:** Experience
- **Dependencies:** None
- **Verification method:** Demonstration
- **Acceptance criteria:** Failure scenarios show correct messages
- **Status:** Approved
- **Risk if unmet:** Unsafe retry by a user

### MRS-UX-017 — Investigation support

- **Statement:** The system shall let authorized users search cases, actions and evidence within their scope.
- **Rationale:** Investigation is daily work
- **Source:** Stakeholder (OBJ-11, SN-6)
- **Priority:** Medium
- **Category:** Non-functional: 11.7 Operational investigation
- **Owner:** Experience
- **Dependencies:** MRS-EVD-004
- **Verification method:** Demonstration
- **Acceptance criteria:** A seeded case is found by identifier and filters
- **Status:** Approved
- **Risk if unmet:** Slow disputes

### MRS-GOV-020 — Data minimization

- **Statement:** The system shall collect and send to providers only fields a declared purpose needs.
- **Rationale:** Less data, less harm
- **Source:** Regulation (applicability unconfirmed) (OBJ-16, SN-2)
- **Priority:** Critical
- **Category:** Non-functional: 11.8 Data minimization
- **Owner:** Privacy (BC-15)
- **Dependencies:** None
- **Verification method:** Analysis
- **Acceptance criteria:** Field inventory maps each field to a purpose
- **Status:** Approved
- **Risk if unmet:** Unlawful processing

### MRS-GOV-021 — Purpose limitation

- **Statement:** The system shall not use tenant data for another purpose, including model training, without recorded permission.
- **Rationale:** Trust and law
- **Source:** Regulation (applicability unconfirmed) (OBJ-16, SN-2)
- **Priority:** Critical
- **Category:** Non-functional: 11.8 Purpose limitation
- **Owner:** Privacy (BC-15)
- **Dependencies:** MRS-GOV-020
- **Verification method:** Inspection
- **Acceptance criteria:** Each use has a recorded basis
- **Status:** Approved
- **Risk if unmet:** Breach of trust

### MRS-GOV-022 — Access control for personal data

- **Statement:** The system shall permission-check access to personal data and record privileged access.
- **Rationale:** Insider risk
- **Source:** Operational (OBJ-16, SN-2)
- **Priority:** Critical
- **Category:** Non-functional: 11.8 Access control
- **Owner:** Privacy (BC-15)
- **Dependencies:** MRS-SEC-003
- **Verification method:** Test
- **Acceptance criteria:** Privileged reads appear in the record
- **Status:** Approved
- **Risk if unmet:** Misuse

### MRS-GOV-023 — Retention

- **Statement:** The system shall have an approved retention period for each data class before real data is collected.
- **Rationale:** Keeping everything is a liability
- **Source:** Regulation (applicability unconfirmed) (OBJ-17, SN-2)
- **Priority:** Critical
- **Category:** Non-functional: 11.8 Data retention
- **Owner:** Privacy (BC-15)
- **Dependencies:** None
- **Verification method:** Inspection
- **Acceptance criteria:** Approved schedule covers every class
- **Status:** Approved
- **Risk if unmet:** Unlawful retention

### MRS-GOV-024 — Deletion

- **Statement:** The system shall erase personal data on an authorized request without breaking evidence integrity.
- **Rationale:** Erasure duties and history both apply
- **Source:** Regulation (applicability unconfirmed) (OBJ-17, SN-2)
- **Priority:** Critical
- **Category:** Non-functional: 11.8 Deletion
- **Owner:** Privacy (BC-15)
- **Dependencies:** MRS-EVD-002
- **Verification method:** Test
- **Acceptance criteria:** Erased data is unrecoverable from live stores; ledger still verifies
- **Status:** Approved
- **Risk if unmet:** Non-compliance or broken evidence

### MRS-GOV-025 — Consent

- **Statement:** The system shall check consent before acting where consent is the basis for a use or contact.
- **Rationale:** Honour choices
- **Source:** Regulation (applicability unconfirmed) (OBJ-17, SN-2)
- **Priority:** High
- **Category:** Non-functional: 11.8 Consent
- **Owner:** Privacy (BC-15)
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** Withdrawn consent blocks the use
- **Status:** Approved
- **Risk if unmet:** Unwanted contact

### MRS-GOV-026 — Sensitive data

- **Statement:** The system shall detect and redact payment card data and credentials submitted by customers before storage or model use.
- **Rationale:** Avoid holding what cannot be protected
- **Source:** Operational (OBJ-16, SN-2)
- **Priority:** Critical
- **Category:** Non-functional: 11.8 Sensitive-data handling
- **Owner:** Privacy (BC-15)
- **Dependencies:** MRS-INT-001
- **Verification method:** Test
- **Acceptance criteria:** Seeded card numbers never persist
- **Status:** Approved
- **Risk if unmet:** Serious breach

### MRS-GOV-027 — Residency dependency

- **Statement:** The system shall record each tenant's region and add no new processing location without review.
- **Rationale:** Transfer rules
- **Source:** Regulation (applicability unconfirmed) (OBJ-17, SN-5)
- **Priority:** High
- **Category:** Non-functional: 11.8 Data residency
- **Owner:** Privacy (BC-15)
- **Dependencies:** MRS-TEN-002
- **Verification method:** Inspection
- **Acceptance criteria:** Processing map matches configuration
- **Status:** Approved
- **Risk if unmet:** Unlawful transfer

### MRS-GOV-028 — Privacy auditability

- **Statement:** The system shall record privacy requests and their fulfilment with deadlines.
- **Rationale:** Show what was done
- **Source:** Regulation (applicability unconfirmed) (OBJ-17, SN-6)
- **Priority:** High
- **Category:** Non-functional: 11.8 Auditability
- **Owner:** Privacy (BC-15)
- **Dependencies:** None
- **Verification method:** Inspection
- **Acceptance criteria:** Each request has outcome and date
- **Status:** Approved
- **Risk if unmet:** Missed duty

### MRS-REL-018 — Backups

- **Statement:** The system shall back up authoritative data and evidence to storage that production credentials cannot delete.
- **Rationale:** Durability and drills do not survive deletion or ransomware
- **Source:** AMD-001 (OBJ-15, SN-6)
- **Priority:** Critical
- **Category:** Non-functional: AMD-001
- **Owner:** Operations
- **Dependencies:** None
- **Verification method:** Test
- **Acceptance criteria:** A production identity cannot delete a backup; restore succeeds
- **Status:** Approved
- **Risk if unmet:** Durability and drills do not survive deletion or ransomware

### MRS-GOV-030 — Erasable evidence

- **Statement:** The system shall keep personal data out of the evidence ledger except as ciphertext under a per-subject key or as a keyed reference.
- **Rationale:** Erasure must not require rewriting evidence
- **Source:** AMD-001 (OBJ-16, SN-2)
- **Priority:** Critical
- **Category:** Non-functional: AMD-001
- **Owner:** Evidence authority (BC-13)
- **Dependencies:** None
- **Verification method:** Analysis
- **Acceptance criteria:** Destroying a subject key leaves the chain verifiable and the data unreadable
- **Status:** Approved
- **Risk if unmet:** Erasure must not require rewriting evidence
