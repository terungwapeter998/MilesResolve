# Program IV — Decision Authority, Policy and Controlled Execution (Phases 15–19)

Status: PROPOSED. Not authorized.

## Charter

| Element | Content |
|---------|---------|
| Mission and scope | Deterministic authority and controlled, verified execution |
| Exclusions | Model calls inside decisions; autonomy above L3 at first; generic connector catalogue |
| Requirements | SR-21–SR-28 |
| Architecture | policy-authz, workflow, execution-gateway, ledger (S7–S10) |
| Prerequisites | Program II exit; IF-06 contract; ADR-005, 007 |
| Work packages | The five phases below |
| Data and authority | Policies, decisions, approvals, workflow state, attempts, evidence |
| Security and privacy | Separation of duties, parameter binding, credential custody, stop switches |
| Reliability and failure | Fail closed; unknown is a state; reconcile before retry |
| Implementation | One action type (refund, development store) end to end before a second |
| Verification | Bypass, tamper, concurrency, crash, duplicate, lost-response tests; TLA+ or property model of the attempt state machine |
| Artifacts | policy, authorization, workflow, gateway and ledger architectures; per phase in [work-items.md](work-items.md) |
| Unresolved decisions | ADR-005, 007; provider idempotency and read-back |
| Exit gates | Program IV row and IG-3, `06` §4 |
| Risks | External systems without idempotency or read-back |
| Change control | Policy and action-contract changes are versioned and approved |

## Phase 15 — Deterministic Policy and Decision Intelligence
- **Scope:** representation, evaluation, precedence, conflicts, versions, explanation, evidence, eligibility, testing, fail-closed, recommendation versus decision.
- **Depends:** 7, ADR-007. **Work:** WP15.1 evaluator as a pure function of versioned inputs; WP15.2 registry.
- **Outputs:** policy architecture, decision model, registry specification, verification plan.
- **Accept when:** identical inputs and version give identical decisions on replay; missing facts and rule conflicts deny or require approval; every decision records its inputs.

## Phase 16 — Authorization, Risk and Human Approval
- **Scope:** risk classes, action authorization, approval identity, expiry, revocation, separation of duties, high-risk controls, emergency stop at tenant, connector, workflow and action scope, evidence, re-evaluation, autonomy levels.
- **Depends:** 6, 15. **Work:** WP16.1 authorized-action issuance; WP16.2 approval API and minimal screen; WP16.3 stop switches.
- **Outputs:** authorization architecture, risk model, approval specification, test strategy.
- **Accept when:** changing any approved parameter invalidates the approval; requester cannot approve where separation applies; expired, revoked or stopped actions never dispatch; limits hold under concurrent requests (cumulative refund cap).

## Phase 17 — Durable Workflow and Distributed State
- **Scope:** lifecycle, transitions, technology, retry, timeout, idempotency, compensation, cancellation, concurrency, versioning, stuck detection, reconciliation; resolution contract states.
- **Depends:** 8, 15, ADR-005. **Work:** WP17.1 technology spike; WP17.2 state model; WP17.3 recovery.
- **Outputs:** workflow architecture, state model, technology decision, recovery test plan.
- **Accept when:** killing the worker at every step ends in a correct terminal or waiting state; in-flight instances survive a definition change; no illegal transition is accepted.

## Phase 18 — Execution Gateway and Outcome Verification
- **Scope:** action contracts, pre-execution authorization check, idempotency keys, isolation, timeouts, unknown outcomes, acknowledgements, independent verification, reconciliation, duplicate prevention, reporting rules; connector port and credential custody (D-1).
- **Depends:** 16, 17, verified connector facts (`05`). **Work:** WP18.1 gateway; WP18.2 refund adapter; WP18.3 verifier and reconciler; WP18.4 external-system simulator.
- **Outputs:** gateway architecture, action catalog, execution contracts, verification strategy.
- **Accept when:** lost response, timeout, duplicate dispatch and delayed webhook never cause a second effect in simulation; acknowledged-but-not-applied stays unverified; an action whose outcome cannot be read back is not eligible for automation.

## Phase 19 — Execution Ledger, Evidence, Audit, Reconciliation
- **Scope:** execution records, append-only evidence, decision and actor references, transitions, external evidence, corrections, reconciliation records, access control, retention, integrity.
- **Depends:** 7, 18; runs alongside both. **Work:** WP19.1 hash chain and checkpoints; WP19.2 audit queries; WP19.3 correction records.
- **Outputs:** ledger architecture, evidence model, audit specification, reconciliation framework.
- **Accept when:** application roles cannot update or delete; tampering is detected; from a case ID an auditor reconstructs request → decision → approval → attempt → verification; a failed evidence write blocks dispatch.

Work items with acceptance evidence for each phase: [work-items.md](work-items.md).
