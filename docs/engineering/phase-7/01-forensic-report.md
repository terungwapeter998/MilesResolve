# Phase 7 Forensic Report and Predecessor Dependency Check (D01, D02)

Status: DRAFT for owner review; not independently reviewed. Created 2026-12-21. Branch `phase-7-data-foundation`.
Labels: VERIFIED (run and observed), OBSERVED (read in code or documents), MISSING, DEFECTIVE, DEFERRED, UNKNOWN.

## 1. What exists

| Area | Finding | Label |
|---|---|---|
| Runtime | Node 24, TypeScript 6 (type stripping), `pg` 8.23.1; no ORM, no web framework (`node:http`) | OBSERVED, `package.json` |
| Database | PostgreSQL; tested on 16.6. SQL migrations in `libs/*/sql`, PL/pgSQL for rules | VERIFIED |
| Modules | One registered module, `identity-access`; shared `libs/tenant-context` | VERIFIED, `architecture/module-map.json` |
| Persisted domains | Tenancy (BC-01) and identity/access (BC-02) only | VERIFIED, `03-data-dictionary.md` |
| Business data | No customer, conversation, case, order or other business table. `security/tests/rls/reference_schema.sql` is a test fixture, not product schema | VERIFIED |
| Persistence paths | `pg-session-ports.ts` (constant parameterised SQL), `api/index.ts` (`decideInDatabase`, `recordDenial`), `with-tenant.ts` (transaction and token) | OBSERVED |
| Migration runner and applied-migration record | None. Order is implied by test harnesses; nothing records what a database has had applied | MISSING |
| Deployed database, production data, backups | None found in the repository or earlier phase reports | UNKNOWN beyond that |
| Money, quantities, business time zones | No such column exists. All instants are `timestamptz` | VERIFIED |
| Cascading deletes | None declared | VERIFIED, data dictionary |

## 2. Defects found and fixed

Each was reproduced before being fixed (`MR_BASELINE=1 python security/tests/rls/run_data_integrity_tests.py`), except D-F08, which was found
when a Phase 7 migration accepted bad data during testing and was then reproduced in isolation.

| ID | Severity (my assessment) | Defect | Fix |
|---|---|---|---|
| D-F01 | Critical | Two administrators revoking each other (membership or role) at once both committed; a tenant could lose every administrator, and an actor used authority already being removed | identity 004: `app.lock_authority()` |
| D-F02 | High | The runtime role could forge security events: a temporary trigger satisfied the `pg_trigger_depth()` check | tenancy 003: no TEMPORARY privilege |
| D-F03 | High | `mr_platform` could insert any tenant lifecycle history directly | tenancy 003: origin trigger; actor and time set by the database |
| D-F04 | Medium | Memberships could be deleted (erasing "revoked is final"); history tables could be truncated | tenancy 003, identity 004 |
| D-F05 | Medium | A session could be created for a disabled principal, including by racing the disable | identity 004 |
| D-F06 | Medium | A role could be given to a membership being revoked at the same moment | identity 004: target row lock |
| D-F07 | Low | A security event could name another tenant's membership (owner or auditor writes) | identity 004: composite foreign key |
| D-F08 | High | Foreign keys added by the table owner on forced-RLS tables are marked valid **without checking existing rows**. Affects `membership_principal_fk` (identity 001) | identity 004 validates as a bypass-RLS role and checks the older key for orphans |
| D-F09 | Low (performance) | The denial de-duplication lookup read every event of the tenant | identity 004: partial index |

## 3. Phase 5 and 6 dependency check

| Foundation | Result |
|---|---|
| Signed tenant token, `app.current_tenant()`, active-tenant check | Preserved; all isolation suites pass unchanged |
| Forced RLS on every `app` table, including the new one | VERIFIED by the catalogue checks |
| Identity, membership, roles, `app.decide` | Not redesigned. Two trigger functions replaced with the same rules plus locks; identity suite passes unchanged |
| Competing identity or authorization tables | None added |
| Phase 6 residual R9 (no decision gate on business data) | **Still open.** There is no business table to gate. See `06-persistence-contracts.md` section 1 |

## 4. Baseline before changes

Unit 133/133, architecture 15/15, database cases 224/224, Python tool tests 67/67, no skips.
