# Phase 5 Verification Results (first increment)

| Field | Value |
|---|---|
| Document ID | P5-D44 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Environment: Windows 11, PostgreSQL 16.6, Node 24.19.0, Python 3.12; temporary cluster per run; all runtime roles `NOSUPERUSER NOBYPASSRLS`. Commit base `8fb1443`; changes uncommitted at the time of the runs.

## Full run, 2026-12-20 22:36 to 22:40 UTC

| Check | Result |
|---|---|
| `run_tenant_registry_tests.py`, three consecutive runs | 51 cases (51 tests, 0 hazards); 0 failed, 0 failed, 0 failed |
| `run_rls_tests.py` | 47 cases (34 tests, 13 hazards); 0 failed |
| `run_signed_context_tests.py` | 38 cases (36 tests, 2 hazards); 0 failed |
| `npm run verify` | 25 unit and 15 architecture tests pass, 0 skipped; 0 modules checked |
| CI tooling tests / migration tests / release tests | 31 / 20 / 15, all OK |
| `check_workflows.py`, `check_no_skips.py`, `check_no_tenancy_ceiling.py`, `check_migrations.py` | 0 violations each |
| `scan_secrets.py --worktree` | 235 files, 0 findings |

The registry suite ran for about 40 s per run.

## Test-first evidence

The registry runner was written before the migration; its first run failed with `FileNotFoundError` for `002_tenant_registry.sql` (feature missing). After the migration was written all 51 cases passed on the first run, so the strength of the suite was checked by mutation, not assumed.

## Mutation checks (22:29 to 22:34 UTC): 15 defects injected into migration 002, each must fail the suite

| Mutant | Failing cases |
|---|---|
| Active-state check removed | 7 |
| Unknown-tenant check removed | 1 |
| Any transition allowed | 2 |
| Version check removed | 1 |
| Reason check removed | 2 |
| Transition event not written | 2 |
| Deletion allowed | 1 |
| Identity columns mutable | 1 |
| `revoked` not final | 1 |
| Runtime role granted update on all membership columns | 1 |
| Idempotency key merges different attributes | 1 |
| `app.current_tenant()` left on the old verifier | 8 |
| Membership foreign key removed | 2 |
| Platform role may insert a state | 1 |
| Stale-version check removed | 2 |

15 of 15 caught. For the tenant-ceiling checker four pattern families were removed one at a time; each removal failed a test (the first attempt at the fourth did not apply because of a shell escaping error and was redone). Also fixed by test first: a false positive in the migration linter (`EXECUTE FUNCTION`), a per-tenant false positive and a self-match in the ceiling checker.

## Not verified

Linux and GitHub execution of any of this; `REPEATABLE READ` and `SERIALIZABLE` behaviour; real PgBouncer (ADR-030 E-2); per-row cost of the extra registry lookup (E-3, now with one more lookup per policy check); behaviour on a populated database; every component above the database (doc 01 section 2); any noisy-neighbour or capacity result; independence of review (none). Tenant isolation of the application is **not** established by this increment.
