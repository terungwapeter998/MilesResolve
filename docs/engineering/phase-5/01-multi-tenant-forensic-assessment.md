# Multi-Tenant Forensic Assessment

| Field | Value |
|---|---|
| Document ID | P5-D01 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Evidence classes: OBSERVED, VERIFIED, INFERRED, PROPOSED, APPROVED, IMPLEMENTED, DEFERRED, REJECTED, UNKNOWN. Stage 1 was read-only: nothing but this directory was written.

## 1. Baseline

| Item | Value | Source |
|---|---|---|
| Repository | `terungwapeter998/milesresolve`, public | `git remote -v` |
| Starting commit | `8fb14432341a965f9df747c4f607f24fefdfbf64` | `git rev-parse HEAD` |
| Starting branch | `phase-4-first-increment` (pushed, same head) | `git branch --show-current` |
| Working tree | Clean: 0 modified, 0 untracked | `git status -s` |
| Tags | 2 existing | `git tag -l` |
| Work branch | `phase-5-tenant-foundation`, created from the starting commit | `git checkout -b` |
| Database access | A temporary local PostgreSQL 16.6 cluster per suite run (superuser inside the temporary cluster, application roles `NOSUPERUSER NOBYPASSRLS`); no shared, staging or production database exists | suite output |
| Production data | None exists (rule SR-06 stands) | Phase 3 |
| Access limitations | GitHub settings not readable (CLI not signed in); `main` last observed `protected: false`; the Phase 4 recommendation "do not start Phase 5 until `main` is protected and CI is green" is **unmet** | Phase 4 doc 45 section 33 |

Commands executed (all read-only except the two suite runs, which create and delete temporary clusters): `git rev-parse`, `git status -s`, `git ls-files`, `git tag -l`, `git remote -v`; `grep` over `docs/phase-2`, `docs/phase-0`, `docs/security`, `reference_schema.sql` and `001_signed_tenant_context.sql`; `python security/tests/rls/run_rls_tests.py` (47 cases, 0 failed, exit 0); `python security/tests/rls/run_signed_context_tests.py` (38 cases, 0 failed, exit 0), both at 22:18 to 22:19 UTC.

## 2. What exists

The repository contains documentation, a TypeScript library (`libs/tenant-context`: token mint and verify, `withTenant`), one SQL migration, the reference schema used by the isolation suites, and verification tooling. **There is no application: no API routes, authentication, sessions, user or membership tables, tenant table, workers, queues, workflows, caches, object storage, search, vector store, AI gateway, integrations, webhooks, analytics or exports.** (`git ls-files` lists no source outside the paths above.) Every Phase 5 control for those areas is therefore a design, with no existing behaviour to assess. No finding below is derived from code that does not exist.

## 3. Findings

| ID | Path | Current behaviour | Implication and failure scenario | Expected | Treatment | Verification | Class |
|---|---|---|---|---|---|---|---|
| T-F01 | `security/tests/rls/reference_schema.sql`; `libs/tenant-context/sql/001_…sql` | `tenant_id` is a bare `uuid`; no `tenants` table; no foreign key to a tenant identity | Any well-formed UUID with a valid signature acts as a tenant. Nothing proves it exists. Data integrity: a typo or forged id creates an orphan that RLS happily isolates | Phase 2 doc 10 rule 3: foreign keys cross schemas only to tenant identity | Create the tenant registry; every tenant table references it | DB test: insert with unknown tenant fails | OBSERVED |
| T-F02 | `001_…sql` `verify_tenant` | Verifies signature, key state, audience, time; **never checks tenant state** | INV-019 (suspended tenants must not continue access) is not enforced below the application. A suspended tenant keeps access for the life of a token (at most 60 s) and indefinitely if minting is not stopped | Missing, unknown, suspended or terminated tenant rejected in the database | Add state to the registry; verifier or `current_tenant()` rejects non-operational states | DB tests per state | OBSERVED |
| T-F03 | `token.ts` claims | Claims are `tid, kid, iat, exp, jti, aud`. No principal, membership or authorization context | The database cannot attribute an action to a person or workload; audit chains cannot join to an actor; membership revocation cannot be checked | Context carries or can resolve principal and membership (Phase 5 section 8.2) | Design only until Phase 6 supplies identity (ADR-010 deferred); reserve the shape | Review | OBSERVED |
| T-F04 | whole repository | No authenticated boundary mints tokens; `mintTenantToken` is a library function with no caller | "Server-authoritative tenant context" (Law 3) has no server. A caller holding the signing key can mint any tenant | A resolver that derives the tenant from a verified principal and an active membership | Specify the resolver now (doc 12 in the full plan); implement against a stub identity with an interface, not a provider | Unit tests with a fake membership store | OBSERVED |
| T-F05 | whole repository | No membership, user or role tables | Cross-tenant users, revocation and tenant switching cannot be implemented or tested | Membership with status and audit | Registry plus a minimal membership table behind an interface Phase 6 can replace | DB tests | OBSERVED |
| T-F06 | `run_rls_tests.py` | Application roles `mr_app`, `mr_dispatcher` are `NOSUPERUSER NOBYPASSRLS`, non-owner; tables `FORCE ROW LEVEL SECURITY` | Good: tests exercise the real role class, and hazards (superuser, owner, definer, view, session `SET`) are demonstrated as hazards | Same | Keep; extend to new tables | 47 cases pass | VERIFIED |
| T-F07 | `run_rls_tests.py` catalogue | Catalogue checks (policy on every tenant table, forced RLS, `tenant_id` in every unique index and foreign key, no definer function, no bypass role) run only on the **reference schema** | Phase 5 acceptance requires "a CI check fails any tenant table without a policy". It exists as a test of the reference schema, not of migrated product tables (none exist). The one definer function is the allow-listed verifier | Same checks run against the schema produced by the real migration chain | Run the catalogue after applying every migration, including new registry tables | DB test on the migrated schema | VERIFIED (reference); PARTIAL (product) |
| T-F08 | `001_…sql` | `app.current_tenant()` reads only the signed token; the plain `app.tenant_id` setting no longer matters; the hazard "role can choose any tenant" is a rejected case | Closes the forgery path for the database layer | Same | Keep | Signed-context suite, 38 cases | VERIFIED |
| T-F09 | `reference_schema.sql` outbox | Dispatcher role reads all tenants' envelope metadata (`USING (true)`) through a column-limited grant, by design | This is an explicit, narrow cross-tenant path. Envelope `tenant_id` is whatever the producer wrote; no check ties it to the originating resource (Phase 5 section 14.1) | Envelope tenant verified against the producing transaction | Make the outbox write derive `tenant_id` from `current_tenant()`, not from a column the producer supplies | Add an outbox-specific insert test (the existing insert-rejection test runs against `customer`; the catalogue shows the outbox policy has the same predicate, so rejection is expected but not directly tested) | OBSERVED; write-path rejection INFERRED |
| T-F10 | whole repository | No tenant records exist, so there are no orphaned or ambiguous records | The backfill and orphan analysis the brief requires is vacuous today. No tenant is ever assigned automatically | A rule: no automatic assignment | Record the rule; no migration may assign ownership | Migration linter MG-06 (tenant_id on new tables) | OBSERVED |
| T-F11 | `tools/`, `security/tests/`, `.github/`, `libs/` | No constant limiting tenant count (searched) | Law 14 holds in tooling | Same | Keep a search in CI | Search found 0 | VERIFIED |
| T-F12 | docs | Tenant identifier strategy is undecided (random UUID versus time-ordered) | Predictable identifiers are not authorization, but ordering leaks creation time and affects index locality | Decide | Decision paper (doc 10) | Review | UNKNOWN |
| T-F13 | repository | No `jurisdiction` or `data_region` attribute (owner decision D-3 requires them) | Residency and retention rules have nowhere to attach | Columns on the tenant registry | Add to registry | DB test | OBSERVED |
| T-F14 | Phase 3 doc 21 | Platform-operator and break-glass design exists but is PROPOSED; no implementation | Platform cross-tenant access today means a database superuser (a hazard in the suite) | Scoped, time-bound, audited access | Design in doc 15; no implementation without an identity layer | Review | OBSERVED / PROPOSED |
| T-F15 | `docs/phase-2/10-data.md` | The register says "(26)" but lists 28 entities | Counting error in an approved document; ownership map must use the 28 | Correct count | Record; do not edit an approved document silently | Count | OBSERVED |
| T-F16 | `docs/phase-2/10-data.md` | Rule 1 (one module owns its tables) is enforced by tests, not by the database, because modules share one role | Module boundaries are not a tenant boundary and not a database boundary | Dependency and SQL-access tests | Architecture checker covers imports, not SQL access | Review | APPROVED (limit stated) |
| T-F17 | ADR-003 text | ADR-003 states "a missing setting returns nothing rather than everything"; ADR-030 now makes a missing token an error | Wording differs: ADR-003 describes the old behaviour; ADR-030 (approved) supersedes it for the database layer | Record the supersession | Doc 02 | Review | OBSERVED |
| T-F18 | `.github/workflows/security.yml` | The new jobs, including the signed-context suite, have never run on GitHub | Isolation regression is not enforced on merges until the first run and branch protection | Green run, then required checks | Owner actions | GitHub run | OBSERVED |

## 4. Unverified assumptions

The suites ran on Windows with PostgreSQL 16.6; Linux behaviour of the signed-context suite is unverified. Connection pooling behaviour with a real PgBouncer (ADR-030 E-2) and per-row verification cost (E-3) are unmeasured. No capacity figure is claimed.

## 5. Conclusion for Stage 1

Tenant isolation at the database layer is real and tested on a reference schema. Everything above the database (identity, membership, context resolution, lifecycle, workers, caches, storage, AI, integrations) has no implementation and is design-only. The most important implementable gaps are T-F01, T-F02 and T-F13: a tenant registry with lifecycle state enforced inside the database.

## 6. Status addendum after the first implementation increment (2026-12-20, 22:40 UTC)

Stage 1 findings above describe the repository **before** this increment and are left as written. Current status of the ones it touched:

| Finding | Status now | Evidence |
|---|---|---|
| T-F01 no tenant identity to reference | Closed for migrated tables (`app.membership` references the registry; test fixes the five reference tables as the only exceptions). The reference tables themselves still lack the foreign key | `run_tenant_registry_tests.py` |
| T-F02 tenant state never checked | Closed at the database context boundary: unknown and non-active tenants are rejected, including for an unexpired token | same suite, 12 cases; mutation checks |
| T-F05 no membership | Minimal tenant-owned membership exists; identity, invitation flow and roles are Phase 6 | same suite |
| T-F07 catalogue only on the reference schema | The catalogue checks now also run on the schema after migrations 001 and 002 | same suite |
| T-F11 no tenant-count ceiling | A CI check (TC-01) now enforces it | `tools/ci/check_no_tenancy_ceiling.py` |
| T-F12 identifier strategy | Decided in doc 10 (random UUID, immutable) | doc 10 |
| T-F13 no jurisdiction or region | Columns exist, required, immutable; no database default | doc 10 |
| T-F03, T-F04, T-F09, T-F14, T-F18 | Unchanged: open | |
