# Governance, Change Control, Risks and Assumptions

Deliverables 47 and 49. Status: **PROPOSED**.

## 1. Approval authority

The Project Owner approves baselines, ADRs, gates, exceptions, autonomy promotion, production access and launch. Engineering agents prepare decisions and do not take them (E-06 §31). Approval is recorded as a dated entry naming the commit approved.

## 2. Change control

Applies to the constitution, laws, program boundaries, authority model, critical architecture and requirements.

1. Open a change record in `docs/changes/` with: baseline, proposed change, reason, evidence, affected requirements, risk, migration and rollback.
2. Review impact on invariants and traceability.
3. Owner approves or rejects.
4. Apply, update traceability, tag.

Never edit an approved baseline silently. A conflict with E-06 keeps the stronger invariant until formally overridden. Stop conditions (directive §18) are recorded as risks with impact, proposed resolution and required approval.

## 3. Evidence standards

Claims cite a file, commit, test run or drill. Statuses per E-06 §32. Unknown stays unknown.

## 4. Risk register

L and I: High, Medium, Low (judgement, not measurement).

| ID | Risk | L | I | Treatment |
|----|------|---|---|-----------|
| R-01 | Scope (30 phases, 12 subsystems, 15 capabilities) far exceeds capacity; capacity unknown | H | H | Vertical slice first; defer VII; decide OD-06 |
| R-02 | Documentation substitutes for working software | H | H | Every phase exits on executable evidence |
| R-03 | One person plus AI agents: no independent review | H | H | Appoint reviewer for security and IG gates (OD-10) |
| R-04 | External systems lack idempotency or read-back | M | H | Verify before Phase 18; restrict automation |
| R-05 | Cross-tenant exposure | M | H | INV-01, IG-1 |
| R-06 | Customer impersonation leads to loss | M | H | Identity proof rules before consequential actions |
| R-07 | Evidence immutability conflicts with erasure | M | H | ADR-009 before Phase 7 |
| R-08 | No representative data for evaluation | H | M | Synthetic first; pilot shadow mode |
| R-09 | Platform competition and dependence (Shopify, helpdesks) | M | H | Adapters; narrow wedge; validate with pilots |
| R-10 | Model cost or behaviour change | M | M | Gateway, budgets, evaluation gate |
| R-11 | Regulatory duties unknown | M | H | OD-09 and legal advice before real data |
| R-12 | Loss of source design documents held on one machine | M | M | Store approved copies in a controlled place (OD-07) |

**Stop conditions currently triggered:** §18(1) no existing codebase (AI-01, `01` §0); §18(4) isolation not demonstrable (nothing exists); §18(14) no implementation is approved. Each blocks implementation claims, not this documentation.

## 5. Assumptions

| ID | Assumption | If false |
|----|-----------|----------|
| A-01 | No MilesResolve code exists elsewhere | Redo `01` and `03` |
| A-02 | E-04 and E-05 are genuine current approvals | Revisit crosswalk and scope |
| A-03 | Shopify/DTC remains the wedge | Change connectors and first slice |
| A-04 | Pilot tenants will allow development-store and shadow testing | Longer time to evidence |
| A-05 | Managed cloud services are affordable | Revisit ADR-008 |
