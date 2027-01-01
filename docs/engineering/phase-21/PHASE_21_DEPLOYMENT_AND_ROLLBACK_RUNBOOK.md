# Deploy

1. On a disposable database run `tools/db/migrate.py` and the existing suites.
2. Migrations: ledger, support, workspace, in manifest order.
3. Deploy console, worker, ledger together.
4. Assign `support_agent` and `support_manager`; follow the Phase 20 setup.
5. People set their names on My work.

**Roll back:** revoke the roles, or redeploy the earlier console. Migrations are forward only; new tables can stay unused. Never rehearsed.
