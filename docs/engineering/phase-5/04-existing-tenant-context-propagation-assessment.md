# Existing Tenant Context Propagation Assessment

| Field | Value |
|---|---|
| Document ID | P5-D04 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Path as implemented

Caller (none exists) → `mintTenantToken` (library) → `withTenant(pool, token, work)` → `BEGIN`, `set_config('app.tenant_token', $1, true)` (transaction-local, bind parameter) → work → `COMMIT` or `ROLLBACK` → context gone. Inside PostgreSQL, `app.current_tenant()` calls `app_verify.verify_tenant`, which raises on any failure. Evidence: `libs/tenant-context/src/*.ts`, `001_signed_tenant_context.sql`; 25 unit tests and 38 database cases pass (2026-12-20).

## Assessment

| Question | Answer | Class |
|---|---|---|
| Is tenant context embedded in tokens? | Yes, as a signed claim `tid`; there is no user token in the repository | OBSERVED |
| Resolved from server-side membership? | No: no membership store and no resolver | OBSERVED |
| Supplied through headers, bodies or domains? | No such inputs exist (no API); the wrapper takes a token argument only | OBSERVED |
| Can the application role pick a tenant? | Not through the database after migration 001: a forged, wrong-key, expired, wrong-audience or retired-key token is rejected, and a plain `app.tenant_id` is ignored | VERIFIED |
| Does context survive a pooled connection? | Transaction-local only; commit and rollback tests pass; a session-level `SET` is shown as a hazard and banned by the wrapper guard | VERIFIED (direct connection; real PgBouncer not run, E-2) |
| Can a token be replayed? | Yes, within its life (60 s maximum); `jti` is carried but not stored | OBSERVED (accepted in ADR-030) |
| Is tenant state checked? | No (T-F02) | OBSERVED |
| Is the principal attributable? | No (T-F03) | OBSERVED |

## Every way a caller can influence tenant context today

1. By holding a signing key (can mint any tenant). Key custody is a standard (Phase 3 doc 46 D-2), not an implemented system.
2. By having a superuser or `BYPASSRLS` connection (out of the runtime path; catalogue checks the application roles).
3. Through the dispatcher role, which sees outbox envelopes of all tenants by design (T-F09).

No other path exists because no other component exists. Propagation across HTTP, queues, events, workflows, webhooks, AI, retrieval, cache, storage, analytics and exports is **not assessable: those components do not exist.**
