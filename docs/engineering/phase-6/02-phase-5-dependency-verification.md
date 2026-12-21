# Phase 5 Dependency Verification

| Field | Value |
|---|---|
| Document ID | P6-D02 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Verified by re-reading `libs/tenant-context/sql/001` and `002`, and by suite runs on 2026-12-20 (22:36 to 22:40 UTC, PostgreSQL 16.6, Windows, commit content equal to `9f2397d`): registry suite 51 cases ×3 runs, 0 failed; isolation suite 47 cases, 0 failed; signed-context suite 38 cases, 0 failed; 15 of 15 injected registry defects caught.

| Phase 5 output Phase 6 needs | Exists | Verified | Evidence | Limits |
|---|---|---|---|---|
| Authoritative tenant identity | `platform.tenant`, immutable id, jurisdiction and region | Yes | registry suite | no rename or relocation |
| Lifecycle state enforced at the database | six states, nine transitions, versioned events | Yes | registry suite | superuser can truncate; actor is a database user |
| Tenant context rejects unknown and non-active tenants, including mid-token-life | `app_verify.verify_active_tenant` behind `app.current_tenant()` | Yes at `READ COMMITTED` | registry suite | `REPEATABLE READ` untested; per-row cost unmeasured |
| Signed, short-lived tenant context | ADR-030 token and verifier | Yes | 25 unit and 38 database cases | no principal claim (I-F04); no real PgBouncer run |
| Tenant membership | `app.membership` (tenant-owned, forced row security) | Yes, minimal | 4 registry cases | opaque principal, no roles, changes unauthorized (I-F03) |
| Isolation tests on the application role class | `mr_app`, `mr_platform` are `NOSUPERUSER NOBYPASSRLS`, non-owner | Yes | catalogue cases | |
| CI enforcement | workflow includes the suites | **No** | never run on GitHub | `main` unprotected |
| Independent review | none | **No** | | Gate 18 open |

**Verdict.** Phase 5's database-layer foundation is sufficient to start provider-neutral Phase 6 work: tenant identity and state are authoritative below the application, and nothing in Phase 6 needs weakening it. It is **not** sufficient evidence for production: no independent review, no GitHub or Linux run, and everything above the database is unbuilt. Phase 6 work must keep Phase 5's tests green and must not relax any of its checks.

## Interfaces Phase 6 must honour

Tenant context is established only by a verified token for an `active` tenant; the application role cannot read or change the registry; every new table in the `app` schema needs `tenant_id`, a registry foreign key, forced row security and the standard policy (catalogue-enforced); definer functions are limited to an allow-list that a test freezes at two, so any new one needs an explicit test change and security review.
