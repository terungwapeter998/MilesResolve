# Traceability, Fitness Rules and Residual Risks (D24, D26, D27)

Status: DRAFT for owner review.

## 1. Traceability

Columns: requirement, invariant (05), object, test (DI = `run_data_integrity_tests.py`), state. All tests ran locally on 2026-12-21; none has run in GitHub CI.

| Requirement | Invariant | Object | Evidence | State |
|---|---|---|---|---|
| Tenant isolation (INV-001) | DM-01, DM-02 | RLS, composite keys | RLS, TR, DI | IMPLEMENTED AND TESTED |
| Disabled tenant refused (INV-019) | DM-01 | `verify_active_tenant` | TR | VERIFIED (Phase 5) |
| Lifecycle integrity | DM-03, DM-04 | tenancy 002, 003 | TR, DI | IMPLEMENTED AND TESTED |
| Authority holds at commit | DM-06 | identity 004 | DI concurrency cases | IMPLEMENTED BUT NOT FULLY VERIFIED (R3, R4) |
| Session ends with principal | DM-08 | identity 004 | DI | IMPLEMENTED AND TESTED |
| Trustworthy security history | DM-04, DM-12 | tenancy 003, identity 004 | DI | IMPLEMENTED AND TESTED |
| Intent uniqueness (INV-007) | DM-13, DM-14 | idempotency 001 | DI | IMPLEMENTED AND TESTED as a primitive; no business caller |
| Tenant keeps an administrator (owner, 2026-12-21) | DM-16 | identity 005 | DI | IMPLEMENTED AND TESTED |
| Disabled is final (owner, 2026-12-21) | DM-17 | identity 005 | DI, ID | IMPLEMENTED AND TESTED |
| One owner per table | DM-15 | ownership file | DI | IMPLEMENTED AND TESTED |
| Data dictionary matches schema | none | `data_dictionary.py --check` | CI step | IMPLEMENTED AND TESTED |
| Business data decision gate (R9) | none | none | none | BLOCKED: no business table |
| External references | none | none | none | PROPOSED |
| Outbox | none | none | none | DEFERRED to Phase 8 |
| Money and units | none | none | none | PROPOSED (contract only) |
| Retention, erasure | none | none | none | DEFERRED to Phase 26 |

## 2. Fitness rules

| Rule | Check |
|---|---|
| Module boundaries, no cycles, pure domain | `npm run check:arch` |
| Migration header and dangerous statements | `check_migrations.py` |
| Every `app` table tenant-scoped with forced RLS; no definer functions or unsafe views in `app` | catalogue checks (RLS suites, DI) |
| One owner per table | DI |
| Dictionary drift | `data_dictionary.py --check` |

Not enforced by tooling: that SQL in a module touches only its own tables; that foreign keys are validated by a bypass-RLS role.

## 3. Residual risks

| ID | Risk | Severity (my view) | Needs |
|---|---|---|---|
| R1 | No decision gate on business data (Phase 6 R9) | High before real data | contract 06 section 1 with the first table |
| R2 | No migration runner or applied-version record | High before deployment | decision and tool |
| R3 | An operator's grant or platform role revoked while their change is in flight does not stop that change | Medium | a locking path `mr_app` may use |
| R4 | Disabling the acting principal, or revoking a delegation, does not wait for a change in flight | Medium | same |
| R5 | Idempotency records, sessions and events grow without limit | Low now | retention decision (26) |
| R6 | A disabled person can never sign in again with the same provider account; disabling a sole administrator needs an owner-role step first | Medium | accept, or design identity relinking |
| R7 | Performance measured only on one developer machine with default settings and near-empty tables | Medium | workload figures, load test |
| R8 | No backup, restore, replication or connection-limit design | High before deployment | Phase 27 |
| R9 | Temporary-object revoke is lost by a single-database restore | Medium | runbook check |
| R10 | `previous_hashes` in a session grows with each refresh, bounded only by the 12 h lifetime and request rate | Low | cap or rate limit |
| R11 | Superusers and the owner role can bypass every control | Accepted limit | operational access control |
| R12 | No independent review; no Linux or GitHub run | Medium | reviewer; push and CI |

## 4. Owner decisions

Made 2026-12-21: a tenant always keeps an administrator; a disabled principal is not re-enabled; the business definitions were delegated to the agent and are proposed in `10-domain-definitions-and-business-model.md`.

Still open: accept or change the business-table rules (06 section 1) and the definitions, states and pricing model (10).
