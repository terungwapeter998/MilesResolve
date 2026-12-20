# Predecessor Requirement Traceability (Phase 4 baseline)

| Field | Value |
|---|---|
| Document ID | P4-D08 |
| Status | PROPOSED |
| Created | 2026-12-20 |

Only requirements that Phase 4 must enforce are listed. "Approved" follows the registers in `docs/phase-2/17-adrs.md`, `docs/phase-3` and `docs/security/phase-3/46-*`. Nothing here converts a proposal into an approval.

| Requirement | Source | Approval state | Enforced today | Phase 4 treatment |
|---|---|---|---|---|
| FF-01 module imports through api only | Phase 2 15 (ADR-019, approved) | APPROVED | No (no modules) | Checker plus fixture tests (E-F11) |
| FF-02 no cycles | Phase 2 15 | APPROVED | No | Same |
| FF-03, FF-04 intelligence and decision separation (INV-003) | Phase 2 15 | APPROVED | No | Same |
| FF-06 domain layer without framework or I/O imports | Phase 2 15 | APPROVED | No | Same |
| FF-10 no secrets in source | Phase 2 15; Phase 3 SEC-F03 | APPROVED | Partly: `scan_secrets.py` in CI, never run on GitHub | Run once; make a required check (needs E-F01) |
| FF-11 dependencies pinned and scanned | Phase 2 15 | APPROVED | No (no dependencies) | Policy before first dependency (E-F10) |
| FF-05, FF-07 to FF-09, FF-12 | Phase 2 15 | APPROVED | FF-07 on the reference schema only | Owned by Program II; Phase 4 supplies the CI slot |
| Tenant isolation regression tests in CI (Law 6; Phase 3 gate 16) | Phase 3 36, 39 | PROPOSED (Phase 3 unapproved by independent review) | Isolation suite only; M-TC1 suites not in CI | E-F03 |
| ADR-030 signed tenant context | Phase 3 44 | APPROVED 2026-12-20 (owner) | Library and DB tests exist; experiments E-2 to E-6 not run | CI job; migration standard |
| ADR-002 TypeScript | Phase 0, owner decision D-7 | APPROVED 2026-12-20 | Library only | Pin toolchain (E-F06) |
| ADR-008 cloud and IaC, ADR-014 secrets store, ADR-015 containers | Phase 2 register | PROPOSED | No | Decide only when a deployment exists; no provider assumed |
| Pre-implementation prerequisites (independent review, module rules in CI) | Phase 2 20 | Unmet; waiver W-1 (Phase 3 38) covers M-TC1 only | n/a | Waiver ends when M-TC1 evidence is filed; module rules in CI is a Phase 4 deliverable |
| Independent review of Phases 1 to 3 | Phase 3 gate 18 | OPEN — REQUIRED BEFORE PRODUCTION | No | Not producible by this agent |
| Second administrator (SEC-F06) | Phase 3 | OPEN — REQUIRED BEFORE PRODUCTION | No | Code-owner review rule depends on it |
