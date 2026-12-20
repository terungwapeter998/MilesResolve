# Database Tenant Isolation Assessment

| Field | Value |
|---|---|
| Document ID | P5-D05 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Evidence: `reference_schema.sql`, `001_signed_tenant_context.sql`, suite output of 2026-12-20 22:18 to 22:19 UTC on PostgreSQL 16.6 (win32), all exit 0.

| Property | Result | Class |
|---|---|---|
| Application role cannot bypass RLS (no superuser, no `BYPASSRLS`, not owner, no owner role membership) | Catalogue check passes; "cannot assume the owner role", "cannot disable row security", "row_security=off errors" pass | VERIFIED |
| `FORCE ROW LEVEL SECURITY` on every tenant table, policy present | Catalogue passes; negative control (RLS off) shows the leak and the catalogue failing | VERIFIED |
| SELECT, INSERT, UPDATE, DELETE isolation incl. `WITH CHECK` | Cases: reads own rows only; cannot read, update, delete B; cannot insert for B; cannot move a row into B | VERIFIED |
| Missing, malformed, wrong tenant context | No context returns nothing (reference schema) or an error (after migration 001); malformed is an error | VERIFIED |
| Composite foreign keys and uniqueness | Case cannot reference B's customer; same value in two tenants does not collide; catalogue requires `tenant_id` in every unique index and foreign key | VERIFIED |
| Connection reuse | Context does not survive commit or rollback; savepoint rollback restores the previous tenant; prepared statements follow the current tenant | VERIFIED (direct connections) |
| `COPY`, views, materialized views, definer functions | COPY respects RLS; a view owned by a privileged role and a materialized view are demonstrated as hazards and caught by the catalogue; the only definer function is the allow-listed verifier | VERIFIED |
| Superuser and table-owner bypass | Demonstrated as hazards; the model relies on those privileges staying out of runtime | VERIFIED (hazard) |
| Tenant existence and state | **Not enforced** (T-F01, T-F02) | OBSERVED |
| Indexing and query plans | No workload evidence; the only indexes are keys and one unique partial index; no plan analysis was run | UNKNOWN |
| Migration chain on a populated database | One migration; empty database only | VERIFIED (empty); UNKNOWN (populated) |
| Real PgBouncer transaction pooling, per-row verification cost | Not run (ADR-030 E-2, E-3) | NOT VERIFIED |

Runtime roles are separated (`mr_app`, `mr_dispatcher`, `mr_owner` no-login, `mr_verifier`); the approved Phase 2 design also names migrator, worker and ledger-writer roles, which do not exist yet.
