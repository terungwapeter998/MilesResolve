# Verification and Validation Strategy

Deliverable 46. Status: **PROPOSED**.

## 1. Levels

| Level | Proves | Environment | Runs |
|-------|--------|-------------|------|
| Unit and domain invariant, property-based | Rules hold for all generated inputs | Local, CI | Every change |
| Database integrity | Constraints and RLS reject violations | Real PostgreSQL in CI, not a mock | Every change |
| Integration and API contract | Modules and contracts agree | CI | Every change |
| Tenant isolation and authorization | No unpermitted path | CI, two seeded tenants | Every change |
| Workflow state, idempotency, concurrency | Correct under races and duplicates | CI | Every change |
| External integration | Behaviour matches the provider | Provider sandbox or development store | Before connector release |
| Failure injection, recovery, reconciliation | Safe under faults | CI simulator, staging | Release |
| AI and retrieval evaluation, red team | Thresholds met, containment holds | Versioned datasets | On model, prompt, tool change |
| Security testing | Abuse cases fail | Staging | Program gates |
| Performance, load | Approved profile met | Production-like | Release |
| Accessibility, usability | People can do the work correctly | Staging | Phase 21 and later |
| End to end | A case reaches verified resolution | Staging | Release |
| Backup restore, disaster recovery | Recovery objectives met | Production-like | Scheduled drills |

## 2. Record for each critical requirement

The method is in `07`. Each phase specification completes this record before implementation:

| Field | Default |
|-------|---------|
| What and why | The SR text and the mission objective or threat it protects |
| Method and environment | From §1 |
| Required evidence | CI run or drill report tied to a commit, kept with the release |
| Pass criteria | All cases pass, including negative cases; no skipped test |
| Failure response | Gate blocked; fix, or a time-limited owner-approved exception |
| Reviewer | A person or independent reviewer who did not implement it; named at phase entry |

## 3. Rules

1. A security or invariant test must be seen to fail when the control is removed.
2. Criteria are approved before results are known and are not relaxed to pass.
3. A mock cannot be the only evidence for database or provider behaviour.
4. Status labels follow E-06 §32. Tested is not proven.
5. Assurance does not rely only on output produced by the component assessed: the ledger is checked by an independent verifier; outcomes are checked against the external system.
6. Formal modelling is used where it pays: the action-attempt state machine, approval binding and cumulative limits.

## 4. Verification of Phase 0 itself

Checked by script or inspection: all 50 deliverables indexed; all 30 phases have scope, dependencies, outputs and acceptance; all 313 directive work items appear verbatim; every SR has a phase, method and traceability row; critical SRs have a verification record. **Not** checked: technical correctness of the proposals by an independent reviewer.
