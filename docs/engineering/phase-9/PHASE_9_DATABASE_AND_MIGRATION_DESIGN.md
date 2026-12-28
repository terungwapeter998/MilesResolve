# Database and migrations

Status: written by the development agent for this phase; not independently reviewed. Verification status: see the final assessment.

`libs/interaction/sql/002_sender_assertion.sql` and `libs/customer/sql/001_customer_identity.sql`, listed in `db/manifest.txt`. New tables only; nothing to backfill; reversible by dropping them while empty.
Integrity: composite keys, partial unique indexes, guard triggers, no delete or truncate, merge and erasure as triggers. Concurrency: row locks for merges, advisory locks for resolution, unique indexes as the backstop.
The product table is `app.customer_entity` because older isolation tests own the name `app.customer`.
Not verified: upgrade of a database holding Phase 8 data, interrupted migration.
