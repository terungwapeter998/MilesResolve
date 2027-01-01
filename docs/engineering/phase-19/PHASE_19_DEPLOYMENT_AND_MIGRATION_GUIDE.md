# Deployment

Rehearse on a disposable database first: the migration adds triggers to about 30 tables, and a fault in capture stops those writes.

1. `tools/db/migrate.py` (applies workflow 003, execution 003, ledger 001).
2. `node apps/ledger/keygen.ts deploy/secrets/ledger-keys k1`; keep a copy of `public/` elsewhere.
3. Point the anchors volume at storage the database administrators cannot write.
4. Start `ledger` with the rest (`docker compose up`); add it to metric scraping.
5. Give people the evidence roles.

If capture breaks a write path: `UPDATE ledger.producer SET enabled = false WHERE code = '…'` as superuser, record why, fix, re-enable. The gap is permanent.
