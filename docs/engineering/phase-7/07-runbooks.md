# Migration Plan and Data-Integrity Runbooks (D17, D25)

Status: DRAFT. Exercised only on throwaway local clusters; never on a deployed database.

## 1. Phase 7 migrations, in order

| File | Change | Locks | Recovery |
|---|---|---|---|
| `libs/tenant-context/sql/003_registry_history_integrity.sql` | triggers; TEMPORARY revoked | brief, on three tables | drop triggers, grant TEMPORARY |
| `libs/identity/sql/004_integrity_and_concurrency.sql` | functions, triggers, foreign key, index | brief; key validation reads `security_event`; index built `CONCURRENTLY` | forward-only |
| `libs/identity/sql/005_tenant_keeps_administrator.sql` | role, constraint triggers | brief | forward-only |
| `libs/idempotency/sql/001_idempotency_record.sql` | new table and functions | none on existing data | drop them |

Run each as a superuser, with `psql -X -v ON_ERROR_STOP=1 -f <file>` and **without** `-1` (the index cannot be built inside a transaction).
Apply after all Phase 5 and 6 migrations. No backfill: no existing row changes. Old application code keeps working, except that these are now refused: a conflicting concurrent administrative change, removing a tenant's last administrator, and re-enabling a disabled principal.

## 2. Before applying (read only, as a superuser)

```sql
-- orphans hidden by owner-run validation (D-F08): both must return 0
SELECT count(*) FROM app.membership m WHERE NOT EXISTS (SELECT 1 FROM identity.principal p WHERE p.id = m.principal_id);
SELECT count(*) FROM app.security_event e WHERE e.subject_membership IS NOT NULL AND NOT EXISTS
  (SELECT 1 FROM app.membership m WHERE m.tenant_id = e.tenant_id AND m.id = e.subject_membership);
-- active tenants that already have no administrator: appoint one (migration 005 does not change them)
SELECT t.id FROM platform.tenant t WHERE t.state = 'active' AND NOT EXISTS (SELECT 1 FROM app.membership m
  JOIN app.role_assignment r ON r.tenant_id = m.tenant_id AND r.membership_id = m.id AND r.role = 'tenant_admin' AND r.state = 'active'
  JOIN identity.principal p ON p.id = m.principal_id AND p.kind = 'human' AND p.state = 'active'
  WHERE m.tenant_id = t.id AND m.status = 'active');
-- sessions that should already be dead
SELECT count(*) FROM identity.session s JOIN identity.principal p ON p.id = s.principal_id WHERE p.state <> 'active' AND s.revoked_at IS NULL;
```

A non-zero result is an incident: find how the row was written. Do not delete history to make a migration pass.

## 3. If a migration fails

- 003, 004 (up to `COMMIT`), 005 and idempotency 001 are single transactions: nothing is applied. Fix the cause and run again. Tested for 004.
- Index build failed: `DROP INDEX CONCURRENTLY app.security_event_denials;` then run the last statement of 004 again.

## 4. After applying, and after any restore

```sql
SELECT has_database_privilege('mr_app', current_database(), 'TEMPORARY');      -- must be f
SELECT indexrelid::regclass FROM pg_index WHERE NOT indisvalid;                -- must be empty
SELECT tgname FROM pg_trigger WHERE tgenabled = 'D' AND NOT tgisinternal;      -- must be empty
```

A dump of a single database does not carry the database-level `REVOKE`; re-run `REVOKE TEMPORARY ON DATABASE <name> FROM PUBLIC;` after restoring.
`convalidated = true` does not prove a foreign key holds on forced-RLS tables; use the queries in section 2.

## 5. Operating

- Compromised sole administrator: revoke sessions and unlink the external identity at once, appoint a replacement through the owner role, then disable.
- A person who was disabled cannot be re-enabled or sign in with the same provider account again. For temporary removal, suspend the membership.
- `40P01` on an administrative change: run the transaction once more; a refusal the second time is correct.
- Stuck idempotency claim (`in_progress` long after the caller died): check the real outcome first, then `app.idempotency_complete(..., 'unknown', ...)` or the verified result.
- Changes made as the owner role or a superuser bypass authorization triggers. Membership, role and delegation changes are logged in `identity.admin_change`; superusers can disable any of this.
