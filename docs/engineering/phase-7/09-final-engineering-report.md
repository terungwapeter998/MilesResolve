# Phase 7 Final Engineering Report (D22, D23, D28)

Status: SUBMITTED FOR REVIEW; not approved. No independent review has taken place. Created 2026-12-21. Branch `phase-7-data-foundation` (local; not committed or pushed when written).
The multidisciplinary "council" in the brief was one AI agent; its "independent auditor" roles are not independent review.

## A. Summary

The repository persists only tenancy and identity. Phase 7 therefore hardened the integrity of what exists, added one primitive (idempotency), and wrote
the domain model and contracts for what does not exist. It did **not** create customer, conversation, case or other business tables: their rules are undecided.
The owner then decided that a tenant keeps an administrator and that disabling is final (identity 005), and asked for the business definitions (`10`).
Nine defects were found and fixed, the most serious being that two administrators could revoke each other at once and that a foreign key could be marked valid without being checked.

## B to L. Where each section is

| Section | Document |
|---|---|
| B findings, C Phase 5 and 6, D technology | `01-forensic-report.md`, `04-architecture-decisions.md` |
| E modules, F domain model, J tenant integrity | `02-domain-model.md`, `05-invariants-and-transactions.md` |
| G database | `03-data-dictionary.md`, `04-architecture-decisions.md` |
| H invariants, I transactions, K numeric and time | `05`, `04` (ADR-P7-03, 04) |
| L migrations | `07-runbooks.md` |
| O contracts, P outstanding | `06-persistence-contracts.md`, `08-traceability-and-risks.md` |

Deliverables: D01-D02 in 01; D03-D06, D08, D11, D19 in 02; D07 in 03; D09-D10, D14, D16 in 04; D12-D13, D15, D18 in 05; D20-D21 in 06; D17, D25 in 07; D24, D26-D27 in 08; D22-D23, D28 here.

## M. Verification (local, Windows 11, PostgreSQL 16.6, Node 24.19.0, Python 3.12)

| Command | Result |
|---|---|
| `npm run verify` | type check clean; unit 133/133; architecture tests 15/15; 0 violations; 0 skipped |
| `python security/tests/rls/run_rls_tests.py` | 47 cases, 0 failed |
| `python security/tests/rls/run_signed_context_tests.py` | 38, 0 failed |
| `python security/tests/rls/run_tenant_registry_tests.py` | 51, 0 failed |
| `python security/tests/rls/run_identity_tests.py` | 88, 0 failed |
| `python security/tests/rls/run_data_integrity_tests.py` | 32, 0 failed (new) |
| `python security/tests/rls/data_dictionary.py --check` | matches |
| `python -m unittest discover -s tools/{ci,migrations,release}/tests` | 31, 21, 15, all OK |
| `check_migrations.py`, `scan_secrets.py --worktree`, `check_no_skips.py`, `check_pack_reproducible.py` | clean |

**Correction:** an earlier draft said the identity suite passed with the new migrations; it had only loaded the Phase 6 ones. It now loads every migration (`schema_files.py`) and passes 88 of 88.
Existing tests changed for the two owner decisions: three that re-enabled a principal now expect refusal or use a fresh principal, and two allow-lists (policies, definer functions) include the administrator guard. The tenant-context and registry suites test their own stage only.

Against the pre-Phase-7 schema (`MR_BASELINE=1`) the defect cases fail.

Limits: no coverage measurement; no property-based tests; connection loss and unknown-commit were not injected; the Keycloak end-to-end run was **not** repeated (Docker was not running); concurrency cases use timed overlap and eight simultaneous rounds, which shows the behaviour but does not prove every interleaving.

## N. Performance

`python security/tests/rls/measure_data_integrity.py`: 15 s per case, `pgbench`, each sample is BEGIN, set token, one call, COMMIT. Near-empty tables, default settings, one machine. Not capacity figures.

| Call | p50 / p95 / p99 ms, 1 client | p50 / p95 / p99 ms, 16 clients |
|---|---|---|
| `app.decide` | 2.4 / 3.9 / 4.4 | 5.0 / 45.1 / 74.5 |
| `app.lock_authority` | 2.3 / 3.4 / 4.3 | 6.9 / 23.5 / 46.2 |
| idempotency claim, new | 2.1 / 3.5 / 4.2 | 4.9 / 14.9 / 33.0 |
| idempotency claim, replay | 2.5 / 3.6 / 4.3 | 2.9 / 20.0 / 47.7 |

Denial lookup with 50,000 events in one tenant (single `EXPLAIN ANALYZE`): 20.2 ms sequential scan before, 0.29 ms index scan after.
Not measured: lock waits under contention, deadlock frequency, storage growth, connection utilisation, tenant fairness.

## Q. Exit gates

| Gate | Result | Note |
|---|---|---|
| 1 Repository truth | PASS | |
| 2 Predecessor integration | PASS | R9 from Phase 6 remains open, see gate 7 and risk R1 |
| 3 Technology decisions | PASS | |
| 4 Modular monolith | CONDITIONAL | one module; table ownership enforced, SQL access per module is not |
| 5 Canonical model | CONDITIONAL | implemented for tenancy and identity; the rest is proposed |
| 6 Referential integrity | PASS | after D-F07, D-F08 |
| 7 Tenant data integrity | PASS | for existing tables |
| 8 Domain invariants | CONDITIONAL | none defined for business entities |
| 9 Transaction integrity | PASS | |
| 10 Concurrency safety | CONDITIONAL | R3, R4 |
| 11 Numeric and temporal | CONDITIONAL | time verified; money is a contract only, nothing stores it |
| 12 Schema evolution | CONDITIONAL | no migration ledger; no deployed database |
| 13 Data quality | PASS | for existing tables |
| 14 Persistence security | PASS | tested roles; superuser limit stands |
| 15 Performance | CONDITIONAL | indicative measurements only |
| 16 Future compatibility | CONDITIONAL | contracts not yet consumed |
| 17 Traceability | PASS | |
| 18 Residual risk | PASS | submitted |
| 19 Owner approval | NOT TESTED | awaiting the owner |

## R. Recommendation

**CONDITIONALLY READY FOR PHASE 8 REVIEW.** Conditions: the first business table meets `06` section 1 including the decision gate (R1); a migration runner exists before deployment (R2); the CI job passes on Linux; someone other than the author reviews migrations 003 to 005.

This is not production readiness.
