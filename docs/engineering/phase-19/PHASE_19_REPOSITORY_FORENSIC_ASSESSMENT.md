# Repository forensic assessment

Read from source after commit 8235f44. **Nothing was compiled, run or applied**, by the owner's instruction. Targeted reading of the data and execution paths, not every file.

- Modular monolith, TypeScript on Node 24, PostgreSQL 16 with forced row security. Apps: console, worker, intake, operator tools.
- Consequential activity is already recorded in per-domain tables (actions, approvals, authorization, policy, workflow, AI, agents, access, security events). Several are append-only by trigger or grant; none is chained, signed or checked from outside the database.
- `app.security_event`, `identity.admin_change` and `identity.security_log` are audit logs, not an integrity mechanism.
- No signing keys existed. Secrets are files (`apps/shared/secrets.ts`).
- Defect found: `db/manifest.txt` did not list the Phase 17 and 18 migrations, so `tools/db/migrate.py` would have stopped. Fixed.
