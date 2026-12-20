# Adversarial Architecture Review Report

| Field | Value |
|---|---|
| Document ID | P2-D45 |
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

Deliverable 45; directive §22. **Performed by the author of the architecture. It is not the independent review of gate 2.14.** Verdicts judge the design on paper; "unbuilt" means no control exists.

## Verdicts

| Verdict | Count |
|---|---|
| Not prevented | 1 |
| Partly | 11 |
| Prevented by absence | 1 |
| Prevented by design, unbuilt | 7 |

## Questions

### Q1 Can a tenant identifier be forged or substituted?

- **Attack or failure scenario:** User or payload supplies another tenant ID
- **Affected boundary:** TB-01, TB-03
- **Architecture trace:** Tenant comes from session or connection; RLS filters
- **Does the design prevent it?:** Prevented by design, unbuilt
- **Missing controls:** Nothing enforces it until FF-07 to FF-09 exist
- **Remediation:** Build with the first table
- **Verification:** Two-tenant suite

### Q2 Can a worker access data outside its tenant?

- **Attack or failure scenario:** Task keeps a previous tenant context on a pooled connection
- **Affected boundary:** TB-03
- **Architecture trace:** Context is transaction-local, set per task
- **Does the design prevent it?:** Partly
- **Missing controls:** A bug in the job envelope sets the wrong tenant and RLS will obey it
- **Remediation:** Consumers check referenced records belong to the envelope tenant; no session-level settings
- **Verification:** Pool reuse and forged envelope tests

### Q3 Can one domain bypass another's authority?

- **Attack or failure scenario:** Module writes another schema directly
- **Affected boundary:** TB-09
- **Architecture trace:** Dependency rules; owner-only access
- **Does the design prevent it?:** Partly
- **Missing controls:** Shared database role inside a process: not a run-time barrier
- **Remediation:** FF-01, FF-05; separate roles for ledger and dispatcher; accept residual (P2-RISK-01)
- **Verification:** Deliberate violation fails CI

### Q4 Can an AI recommendation reach execution without authorization?

- **Attack or failure scenario:** Injected proposal is dispatched
- **Affected boundary:** TB-05, TB-07
- **Architecture trace:** Proposal enters IF-06 only; gateway needs an authorization record; no import path
- **Does the design prevent it?:** Prevented by design, unbuilt
- **Missing controls:** A future write tool could open a path
- **Remediation:** FF-03, FF-20; ADR for any write tool
- **Verification:** Forged command tests

### Q5 Can an expired approval be used?

- **Attack or failure scenario:** Dispatch after expiry
- **Affected boundary:** TB-07
- **Architecture trace:** Expiry and revocation checked in the claim transaction using database time
- **Does the design prevent it?:** Prevented by design, unbuilt
- **Missing controls:** Call in flight when revoked cannot be recalled
- **Remediation:** State the limit to users
- **Verification:** Expiry race test

### Q6 Can a retry duplicate a consequential operation?

- **Attack or failure scenario:** Timeout then retry after provider forgot the key
- **Affected boundary:** TB-07
- **Architecture trace:** Intent key; unknown goes to reconciliation
- **Does the design prevent it?:** Partly
- **Missing controls:** Providers without keys or with expiry, and unattributable effects
- **Remediation:** Retry only after a read shows no effect; else human
- **Verification:** Lost-response simulation; provider spike

### Q7 Can a workflow become permanently stuck?

- **Attack or failure scenario:** Signal lost or engine defect
- **Affected boundary:** Execution
- **Architecture trace:** Timers, age alerts, needs_human
- **Does the design prevent it?:** Partly
- **Missing controls:** No owner of the needs_human queue is named; no deadline
- **Remediation:** Deadline and escalation owner per action type
- **Verification:** Stuck-state test

### Q8 Can an acknowledgement be mistaken for completion?

- **Attack or failure scenario:** API success reported as refunded
- **Affected boundary:** Execution to Case
- **Architecture trace:** Only the verifier sets verified; wording from state
- **Does the design prevent it?:** Prevented by design, unbuilt
- **Missing controls:** Money reaching the customer is beyond any read-back
- **Remediation:** Word messages as issued, not received
- **Verification:** No-effect simulation; wording tests

### Q9 Can the ledger disagree with execution state?

- **Attack or failure scenario:** State committed without evidence
- **Affected boundary:** Evidence
- **Architecture trace:** Same transaction through the append port
- **Does the design prevent it?:** Partly
- **Missing controls:** Provider effect can precede our record; ledger restored to an earlier point
- **Remediation:** Intent before call; reconcile after restore; checkpoints outside the database
- **Verification:** Restore drill

### Q10 Can a customer identity be incorrectly merged?

- **Attack or failure scenario:** Shared email or phone
- **Affected boundary:** Customer
- **Architecture trace:** Deterministic rules and humans only
- **Does the design prevent it?:** Partly
- **Missing controls:** Shared or recycled identifiers satisfy a rule wrongly
- **Remediation:** Verification level per action; reversible merge; shared-identifier flag
- **Verification:** Adversarial identity set

### Q11 Can stale knowledge produce an unauthorized answer?

- **Attack or failure scenario:** Withdrawn policy text cited
- **Affected boundary:** Knowledge
- **Architecture trace:** Withdrawal and validity checked at query time
- **Does the design prevent it?:** Partly
- **Missing controls:** Outdated but still published content; cached drafts
- **Remediation:** Review dates on documents; drafts expire; rules come from policy, not documents
- **Verification:** Withdrawal and expiry tests

### Q12 Can an integration write directly into authoritative state?

- **Attack or failure scenario:** Adapter or webhook sets case status
- **Affected boundary:** BC-12
- **Architecture trace:** Adapters produce observations only
- **Does the design prevent it?:** Prevented by design, unbuilt
- **Missing controls:** Depends on module rules
- **Remediation:** FF-01, FF-05
- **Verification:** Contract tests

### Q13 Can a cache leak tenant information?

- **Attack or failure scenario:** Key without tenant
- **Affected boundary:** Caches
- **Architecture trace:** No cache initially; tenant prefix rule
- **Does the design prevent it?:** Prevented by absence
- **Missing controls:** A future cache
- **Remediation:** Lint on cache keys when introduced
- **Verification:** Collision test

### Q14 Can analytics expose data outside tenant scope?

- **Attack or failure scenario:** Aggregate or export across tenants
- **Affected boundary:** Insight
- **Architecture trace:** RLS on projections; export job under tenant context
- **Does the design prevent it?:** Partly
- **Missing controls:** Cross-tenant platform metrics need a separate, non-personal path
- **Remediation:** Platform metrics from counts only, via a defined role
- **Verification:** Export and aggregate tests

### Q15 Can an AI outage prevent essential non-AI operations?

- **Attack or failure scenario:** Provider down
- **Affected boundary:** AI Runtime
- **Architecture trace:** Intake, case, policy, approval, execution have no model dependency
- **Does the design prevent it?:** Prevented by design, unbuilt
- **Missing controls:** Routing may rely on classification
- **Remediation:** Default queue without classification
- **Verification:** Outage test

### Q16 Can one domain's failure cascade?

- **Attack or failure scenario:** Slow connector exhausts workers or connections
- **Affected boundary:** Worker fleet, database
- **Architecture trace:** Deadlines, breakers, per-connector limits, no external call in a transaction
- **Does the design prevent it?:** Partly
- **Missing controls:** One process pool and one database are shared
- **Remediation:** Pool budgets per module; consider extraction on measurement
- **Verification:** Load and fault tests

### Q17 Can a change break contracts silently?

- **Attack or failure scenario:** Field renamed
- **Affected boundary:** Contracts
- **Architecture trace:** Schema diffs and compiler
- **Does the design prevent it?:** Partly
- **Missing controls:** Meaning changes pass structural checks; no CI yet
- **Remediation:** FF-17 to FF-19; review rule for meaning
- **Verification:** Deliberate break fails CI

### Q18 Can a privileged operator bypass tenant governance?

- **Attack or failure scenario:** Cloud or database administrator reads or edits
- **Affected boundary:** TB-08
- **Architecture trace:** Grants and two persons for the application path
- **Does the design prevent it?:** Not prevented
- **Missing controls:** Infrastructure administrators are outside application controls; a sole owner cannot separate duties
- **Remediation:** Separate cloud roles, access logging outside the account, external checkpoints; accept or staff a second person (P2-RISK-03)
- **Verification:** Access review; checkpoint check

### Q19 Can the system recover from worker failure after an external effect?

- **Attack or failure scenario:** Killed after call, before record
- **Affected boundary:** Execution
- **Architecture trace:** dispatching was committed first; recovery treats it as unknown and reads
- **Does the design prevent it?:** Partly
- **Missing controls:** Depends on the provider offering attributable read-back
- **Remediation:** Spike before Phase 18; restrict automation otherwise
- **Verification:** Kill test at each step

### Q20 Can an auditor reconstruct why an action was authorized and executed?

- **Attack or failure scenario:** Dispute months later
- **Affected boundary:** Evidence
- **Architecture trace:** Chain holds inputs, version, approval, attempts, verification
- **Does the design prevent it?:** Prevented by design, unbuilt
- **Missing controls:** Erased subjects leave unreadable fields; referenced documents must be retained
- **Remediation:** Retain policy and knowledge versions referenced by decisions
- **Verification:** Reconstruction exercise

## Defects found while drafting and corrected in this baseline

| ID | Defect | Correction |
|---|---|---|
| AR-F1 | Decision code would reach model code through the customer module, which computed AI signals | Signals computed in resolution; dependency check added (FF-04) |
| AR-F2 | Phase 0 attempt states could not distinguish "not sent" from "sent, result lost" | dispatching state committed before the call |
| AR-F3 | "Only the gateway holds credentials" ignored read access by the API process | Read and write credentials separated, with an unverified provider condition |
| AR-F4 | Twelve subsystems omit case management, a core domain | case module and BC-05 |
| AR-F5 | An outbox dispatcher needs cross-tenant reads that tenant policies forbid | Dedicated role limited to envelope columns (IF-16) |
