# Database Isolation and RLS Assessment

| Field | Value |
|---|---|
| Document ID | P3-D15 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

## What was tested

`security/tests/rls/run_rls_tests.py` starts a throwaway PostgreSQL cluster, loads `reference_schema.sql` and runs 47 cases. **PostgreSQL 16.6 on Windows: 47 passed, 0 failed.** This verifies the design pattern, not a product.

## Topics required by §7.3

| Topic | Result |
|---|---|
| Roles and ownership | Owner is NOLOGIN; application role is not owner and has no membership. Tested |
| FORCE ROW LEVEL SECURITY | Owner bypasses without it. Reproduced |
| Session variables and pooling | SET LOCAL ends with commit and rollback on a reused session; SET leaks. Tested on one connection; **a real pooler is NOT VERIFIED** |
| Rollback and nested transactions | Savepoint rollback restores previous context. Tested |
| Prepared statements | Forced generic plan follows current context. Tested |
| Raw SQL and injection | Application role can set any tenant. Reproduced: RLS does not stop injection |
| Administrative bypass | Superuser and BYPASSRLS see everything. Reproduced |
| Views, materialized views, definer functions | All three leak. Reproduced; catalogue check fails on each |
| Constraints | Unique and foreign keys without tenant_id leak or cross. Reproduced |
| Worker and dispatcher | Dispatcher reads envelopes only. Tested |
| Migration privileges | Migrator acts as owner; must not be a runtime credential. Not testable yet |
| Cross-tenant reporting | Forbidden for runtime roles; platform metrics come from per-tenant projections |
| Backup and restore | Dump needs a role that bypasses RLS; restrict it. NOT VERIFIED |

## Design rules added

- Every table has `tenant_id`; every unique index and foreign key includes it. Global reference tables need an explicit, reviewed exception in the check.
- Exactly one tenant predicate per policy. No definer functions or materialized views of tenant data; views use `security_invoker`.
- The dispatcher gets column grants on the outbox only (SEC-F14).
- The checks must cover every application schema (one per context), not only `app` as in the fixture.

## ADR-030 Tenant context integrity (PROPOSED)

**Superseded in detail by 44 (signed, fail-closed token verified in the database; APPROVED as baseline 2026-12-20, see 46).** The options table below is kept as the original record.

**Problem:** any code able to run SQL as the application role can choose a tenant (SEC-F07).

| Option | Effect | Cost |
|---|---|---|
| A. Keep the setting; parameterized queries only, lint against string-built SQL | Narrows the path, does not close it | Low |
| B. Signed context verified inside the policy | Injection cannot forge a tenant without the key | Needs a definer function or extension; performance and safety unproven |
| C. A database role per tenant | Database-enforced | Application can still switch roles; role growth with tenants; poor fit |
| D. A database per tenant | Strongest | Cost and migration per tenant; rejected as default |

**Recommendation:** A now; run a short experiment on B before real customer data; then the owner decides to adopt B or accept the residual.
