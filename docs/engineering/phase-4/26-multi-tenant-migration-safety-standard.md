# Multi-Tenant Migration Safety Standard

| Field | Value |
|---|---|
| Document ID | P4-D26 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

A migration must never weaken Phase 2 INV-001 or ADR-030.

## Checks before merge

1. `check_migrations.py` green; any `tenant-impact: high` migration carries a `security-review` reference.
2. The whole migration chain is applied to an empty cluster and the reference catalogue checks pass on the result (FF-07: row security enabled and forced, one tenant predicate per policy, `tenant_id` on every table and in every unique index and foreign key, no definer function in the app schema, no bypass role). Today this is done by `run_rls_tests.py` on the reference schema and `run_signed_context_tests.py` after migration 001; when the product schema exists the catalogue must run against the real migrated schema.
3. The allow-listed definer function is exactly `app_verify.verify_tenant`, owned by `mr_verifier` with a pinned search path (tested).
4. Tests with two tenants: a row of tenant A is not visible, writable or referenceable from tenant B after the migration.

## Data migrations (backfills)

- Run per tenant under that tenant's verified context, in batches with a bound on rows and time, not as one global statement. A superuser or table-owner sweep bypasses row security and is a break-glass operation with a recorded reason (Phase 3 doc 21).
- Resumable and idempotent: record progress per tenant; re-running does not duplicate or skip.
- Verification query per tenant compares counts and checksums before the contract step.
- No tenant-count assumption: batch size and concurrency come from measured capacity, not from a fixed number of tenants; the number of tenants never appears as a constant in a migration or its tooling.

## Tenant-lifecycle interplay

A suspended tenant is still migrated (schema is shared) but its data job is skipped or deferred and recorded. A terminating tenant's data migration must not resurrect deleted rows. Audit and evidence tables are append-only; a migration that rewrites them needs a high-impact review and an integrity check.

## Status

Controls 1 to 3 are implemented and tested on the reference schema. Product-schema checks, per-tenant backfill tooling and lifecycle behaviour: not implemented (no product schema exists).
