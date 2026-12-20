# Forensic Investigation, Existing Architecture Reconstruction and Critical Path Analysis

| Field | Value |
|---|---|
| Document ID | P2-D03, D04, D05 |
| Version | 1.0 |
| Status | APPROVED |
| Approval status | Approved by the Project Owner ([record](24-approval-record.md)) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Related requirements | See 16-traceability.md |
| Related decisions | See 17-adrs.md |
| Change history | 0.1 (2026-12-20): initial Phase 2 issue; 1.0 (2026-12-20): owner approval recorded |

Deliverables 3, 4, 5; directive §4.

## 1. Forensic investigation (3)

Inspected on 2026-12-20 at commit c57414d: every tracked file. **OBSERVED:** 59 tracked files, all Markdown; no source, manifest, schema, migration, test, pipeline, container or infrastructure file. Every heading in directive §4.1 (application, data, communication, security, operational, engineering architecture) is therefore **absent**, not merely undocumented. Code elsewhere is assumed not to exist (OD-01, owner to confirm).

## 2. Findings

### F2-01 No application code exists

- **Evidence source:** git ls-files: only Markdown, README.md and docs/
- **File or module reference:** Repository
- **Relevant code path:** None
- **Existing behavior:** Architecture cannot be reconstructed from code
- **Architectural implication:** There is no existing behaviour to preserve
- **Severity:** Info
- **Confidence:** High
- **Recommended action:** Treat all architecture as target state

### F2-02 No manifests, schemas, migrations, CI, container or infrastructure files

- **Evidence source:** Same listing
- **File or module reference:** Repository
- **Relevant code path:** None
- **Existing behavior:** No enforcement can exist yet
- **Architectural implication:** No rule runs
- **Severity:** High
- **Confidence:** High
- **Recommended action:** Phase 4

### F2-03 README describes capabilities in the present tense

- **Evidence source:** README.md
- **File or module reference:** README.md line 2
- **Relevant code path:** None
- **Existing behavior:** Reads as if the product exists
- **Architectural implication:** Conflicts with MRS-GOV-012 and PB-09
- **Severity:** Medium
- **Confidence:** High
- **Recommended action:** Reword to intended behaviour, with owner consent

### F2-04 Phase 0 attempt states have no state for a call that may have been made

- **Evidence source:** docs/phase-0/03-architecture.md section 5
- **File or module reference:** Action attempt states
- **Relevant code path:** None
- **Existing behavior:** Crash could look like not sent
- **Architectural implication:** Duplicate risk
- **Severity:** High
- **Confidence:** High
- **Recommended action:** Adopt dispatching

### F2-05 Phase 0 places all external credentials in the gateway although reads are also needed

- **Evidence source:** docs/phase-0/03-architecture.md section 1; subsystem S2 source reads
- **File or module reference:** Credential boundary
- **Relevant code path:** None
- **Existing behavior:** Boundary unclear
- **Architectural implication:** Credential sprawl
- **Severity:** Medium
- **Confidence:** High
- **Recommended action:** ADR-026

### F2-06 Twelve subsystems have no case management

- **Evidence source:** docs/phase-0/14-subsystems.md
- **File or module reference:** S1 to S12
- **Relevant code path:** None
- **Existing behavior:** Core domain without owner
- **Architectural implication:** Ownership gap
- **Severity:** High
- **Confidence:** High
- **Recommended action:** BC-05

### F2-07 Phase 0 S3 depends on the model gateway and S7 depends on customer facts

- **Evidence source:** docs/phase-0/14-subsystems.md
- **File or module reference:** S3, S7
- **Relevant code path:** None
- **Existing behavior:** Transitive path from policy to model code
- **Architectural implication:** Authority boundary erosion
- **Severity:** High
- **Confidence:** Medium
- **Recommended action:** Compute signals in resolution

### F2-08 Requirement owners are free-text names, not contexts

- **Evidence source:** docs/phase-1/09 and 10
- **File or module reference:** Owner fields
- **Relevant code path:** None
- **Existing behavior:** Ownership ambiguous
- **Architectural implication:** Traceability effort
- **Severity:** Low
- **Confidence:** High
- **Recommended action:** Map in 16; align at next amendment

### F2-09 AMD-001 requirements have no scenario

- **Evidence source:** docs/phase-1/14-scenarios.md
- **File or module reference:** SC-01 to SC-20
- **Relevant code path:** None
- **Existing behavior:** Behaviour not exercised on paper
- **Architectural implication:** Missed design cases
- **Severity:** Medium
- **Confidence:** High
- **Recommended action:** Add scenarios in Phase 3

### F2-10 Phase 0 ADRs are individually unapproved

- **Evidence source:** docs/phase-0/05-decisions.md
- **File or module reference:** Register
- **Relevant code path:** None
- **Existing behavior:** Stack is not decided
- **Architectural implication:** Rework risk
- **Severity:** Medium
- **Confidence:** High
- **Recommended action:** Approve needed ADRs at program entry

### F2-11 Phase 1 independent review not performed

- **Evidence source:** docs/phase-1/20-blocker-resolution.md
- **File or module reference:** Gate 1.11
- **Relevant code path:** None
- **Existing behavior:** Phase 2 builds on unreviewed requirements
- **Architectural implication:** Rework risk
- **Severity:** High
- **Confidence:** High
- **Recommended action:** Review before Program I exit

### F2-12 Phase 0 data model names a refund-specific intent

- **Evidence source:** docs/phase-0/15 section 2
- **File or module reference:** RefundIntent
- **Relevant code path:** None
- **Existing behavior:** Other actions lack a single-effect key
- **Architectural implication:** Duplicates for other actions
- **Severity:** Medium
- **Confidence:** High
- **Recommended action:** BusinessIntent for every action type

### Status after approval (2026-12-20)

| Finding | State |
|---|---|
| F2-01, F2-02 | Facts about the stage; closed only by building |
| F2-03 | Corrected: README |
| F2-04, F2-05, F2-07, F2-12 | Corrected in Phase 0 documents |
| F2-06 | Resolved: case module |
| F2-08, F2-09 | Corrected: AMD-002 |
| F2-10 | Resolved for the twenty Phase 2 ADRs; ADR-002 and others open |
| F2-11 | **Open:** independent review |

The findings above describe the repository as it was at c57414d.

## 3. Existing architecture reconstruction (4)

| Element | Actual (implemented) | Intended (documents) |
|---|---|---|
| Logical modules | None | Phase 0: twelve subsystems, ten contexts |
| Domain boundaries | None | Phase 0 context map; revised here |
| Data ownership | None | Phase 1 data baseline (approved) |
| Dependency direction | None | 04-system-architecture |
| Communication | None | Phase 0 interfaces IF-01 to IF-10 |
| Transaction boundaries | None | 10-data |
| Trust boundaries | None | 12-security |
| Deployment units | None | API and worker |
| Shared infrastructure | None | PostgreSQL |
| Execution paths | None | Below |
| Failure domains | None | 14-distributed-failure |

## 4. Critical execution path analysis (5)

**No execution path exists to trace.** The following are **PROPOSED** paths used to test the design. Responsibility duplication or bypass in real code cannot be assessed.

| Step | CP-1 Read-only order status | CP-2 Human-approved refund | CP-3 Webhook ingestion | CP-4 Tenant suspension |
|---|---|---|---|---|
| Entry point | Inbound message (IF-02) | Agent request or proposal (IF-06) | Provider webhook (IF-02) | Admin API (IF-15) |
| Authentication | Provider signature | Session with multi-factor for approval | Signature over raw body | Multi-factor session |
| Tenant resolution | From channel connection | Session membership | From connection, not payload | Target tenant named by platform staff |
| Authorization | Disclosure rule for this customer | Policy, limits, approval by another person | Connection active | Platform role with second approver |
| Application service | case, then resolution | case, decision, workflow, execution | interaction or integration | tenancy |
| Domain logic | Customer verification level | Eligibility and cumulative limits | Dedup by provider ID | Lifecycle rules |
| Data access | Own schemas; no foreign tables | decision, execution and ledger through ports | Inbox and message tables | tenancy tables and ledger |
| External communication | Commerce read; model; send | Re-read facts; execute; read back | None beyond the acknowledgement | Identity provider session end |
| Event or background processing | interaction.received | action.authorized, action.state_changed | Outbox event | tenant.state_changed |
| State transitions | received, open, waiting or resolved | authorized to verified or unknown | received, stored, processed | active to suspended |
| Error handling | Say status cannot be confirmed | Reconcile; needs_human | Not stored, not acknowledged; dead letter | Deny privileged writes if evidence fails |
| Evidence | Data used and message sent | Full chain | Receipt record | Administrative record |
| Response | Grounded reply or human queue | State-derived statement | Fast acknowledgement | Confirmed state and held work |
