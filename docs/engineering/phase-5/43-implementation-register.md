# Phase 5 Implementation Register

| Field | Value |
|---|---|
| Document ID | P5-D43 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Status words: IMPLEMENTED, VERIFIED (a test or experiment shows it works, scope stated), PARTIALLY IMPLEMENTED, DEFERRED, BLOCKED. Nothing here has run on GitHub.

| ID | Finding | Item and files | Verification | Status | Remaining risk |
|---|---|---|---|---|---|
| IMP5-01 | T-F01, T-F13 | Tenant registry: `platform.tenant`, immutable identity, jurisdiction and data region, idempotency key; `libs/tenant-context/sql/002_tenant_registry.sql` | 51-case suite on real PostgreSQL, 3 stable runs; 15 of 15 mutants caught | VERIFIED (local, PostgreSQL 16.6, Windows) | Linux not run; rename and relocation deferred; reference tables lack the foreign key |
| IMP5-02 | T-F02 | Lifecycle state machine in the database: nine allowed transitions, version, reason, actor, append-only events, no delete | Same suite: valid chain, 4 invalid-transition groups, stale version, concurrent race (one winner), immutability and append-only as superuser | VERIFIED (local) | Superuser can still `TRUNCATE`; actor is a database user, not a person |
| IMP5-03 | T-F02 | `app.current_tenant()` calls `app_verify.verify_active_tenant`: unknown and non-active tenants rejected after the signature check | Same suite: unknown, five non-active states, suspension and reactivation inside one token life, suspended write refused | VERIFIED at default `READ COMMITTED`; stricter isolation levels not tested | The allow-listed definer set is now two functions (frozen by a test); per-row cost unmeasured (ADR-030 E-3) |
| IMP5-04 | T-F01 | Idempotent provisioning `platform.provision_tenant` | Repeat returns the same tenant; mismatched attributes rejected; six concurrent identical requests give one tenant; five invalid inputs rejected | VERIFIED (local) | No provisioning of dependent resources exists, so "activation prerequisites" are not enforced |
| IMP5-05 | T-F05 | Minimal membership `app.membership`: forced row security, insert as `invited` only, allowed status moves, `revoked` final, one principal in several tenants | Same suite: 4 cases | VERIFIED (local) | No identity, invitation, roles or permissions; any code holding a tenant token can insert and update rows (authorization is Phase 6) |
| IMP5-06 | T-F07 | Catalogue checks run on the migrated schema; definer allow-list; runtime roles and `mr_platform` have no privilege attribute, membership or ownership; platform role cannot read tenant data | Same suite: 12 cases | VERIFIED (local) | Product schema does not exist; the checks cover what the migrations create |
| IMP5-07 | T-F11 | `tools/ci/check_no_tenancy_ceiling.py` (TC-01) in the `verify` job | 4 tests; 4 pattern families mutation-checked; real repository 0 violations | VERIFIED (local) | Pattern-based; prose and non-code files are not scanned |
| IMP5-08 | self-review | Migration linter MG-08 no longer flags `EXECUTE FUNCTION` in trigger definitions | 1 new test (failed first), 20 tests pass | VERIFIED | n/a |
| IMP5-09 | T-F18 | `security.yml`: registry suite in `tenant-isolation`, TC-01 in `verify` | Workflow linter 0 violations | IMPLEMENTED, NOT VERIFIED on GitHub | First run still pending; `pgcrypto` assumption (E-F18) |
| IMP5-10 | T-F03, T-F04, T-F09, T-F14 | Principal in the token, a resolver, outbox tenant provenance, operator access | none | DEFERRED to Phase 6 and later: needs identity or components that do not exist | See doc 01 |
| IMP5-11 | brief sections 14 to 18, 20 | Workers, events, cache, storage, AI, integrations, search, analytics, quotas, failure containment | none | DEFERRED: nothing exists to isolate; rules recorded in docs 04 to 07 | Isolation tests must be written with each component |
| IMP5-12 | brief sections 11.7, 11.8 | Tenant export and termination operations | none | DEFERRED: needs a platform access route (doc 22, consequence 1) | `terminating` tenants cannot be exported through the normal path |
