# Database Migration Engineering Standard

| Field | Value |
|---|---|
| Document ID | P4-D25 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Enforced by `tools/migrations/check_migrations.py` (17 tests; runs in `verify`) and by running every migration against a real PostgreSQL cluster in the isolation suites. Applies to `libs/*/sql/*.sql` and `db/migrations/*.sql`.

## Required for every migration

File `NNN_short_name.sql`, numbers unique and contiguous from 001 (MG-02), and a comment header with: `migration` (equals the file name), `domain`, `purpose`, `compatibility` (expand, contract or neutral), `recovery` (starts with `reversible` or `forward-only`, plus the plan), `tenant-impact` (low, medium, high) (MG-01). Optional markers: `destructive-approved`, `index-lock-ack`, `security-review`.

## Rules checked

| Rule | Meaning |
|---|---|
| MG-03 | `DROP TABLE/SCHEMA/DATABASE`, `DROP COLUMN`, `TRUNCATE`, `DELETE` without `WHERE`, column type change: only with `compatibility: contract` and `destructive-approved: <ref>` |
| MG-04 | `CREATE INDEX` without `CONCURRENTLY` needs an `index-lock-ack` reason (new empty table, or maintenance window) |
| MG-05 | `ADD COLUMN ... NOT NULL` without a default (rewrite and failure risk) |
| MG-06 | table created in the `app` schema without `tenant_id` |
| MG-07 | `DISABLE`/`NO FORCE ROW LEVEL SECURITY`, `BYPASSRLS`, `row_security = off`, `SECURITY DEFINER`, `USING (true)`: only with `tenant-impact: high` and `security-review: <ref>` |
| MG-08 | dynamic SQL (`EXECUTE`, except `GRANT EXECUTE ON`): cannot be analysed, needs `dynamic-sql-reviewed: <ref>` |

Keywords inside comments and string literals are ignored. **Dollar-quoted bodies (`DO $$ … $$`, function bodies) are scanned**, because they execute SQL; an earlier version skipped them, which the self-review (doc 44) showed was a bypass. Dynamic SQL built in a string cannot be analysed, so it is refused unless reviewed (MG-08). The checker reads text; running the migration against a real database (security/tests/rls) remains required.

## Expand and contract

Changes that must work with old and new application versions are split: expand (additive, nullable or defaulted), deploy compatible code, backfill in batches, verify, switch, then contract in a later migration after the old version is retired. A contract migration is never in the same release as the code that stops using the old shape.

## Recovery

Do not assume a migration can be reversed or that reverting code reverses it. Each header states which. Migration 001 is `forward-only`: older application versions that set `app.tenant_id` lose all access (fail closed); the recovery is to roll the application forward. Data-destroying changes require a restore point or export recorded before running, and a restore drill (ADR-027) before any real data exists.

## Execution authority (not yet applicable)

A production migration is a separate, explicitly authorised step, never a side effect of starting an application. It requires: the migration passing the checks, the compatibility note matching the deployed application version, preconditions verified (backup or restore point, lock and duration estimate, tenant-impact review), a named approver, monitoring during, and post-checks (doc 26 and 33). No production exists to run one against: **NOT VERIFIED**. Concurrent execution and retry safety need a runner with an advisory lock and a ledger table; neither exists and must be built before the first product migration.
