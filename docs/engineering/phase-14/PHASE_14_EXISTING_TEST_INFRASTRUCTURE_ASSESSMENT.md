# Existing test infrastructure

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

- `node --test` over `libs/*/test`, `modules/*/test`, `apps/test` (package.json `test:unit`); `test:arch`, `check:arch`.
- Python suites against a real PostgreSQL in `security/tests/rls`, driven by `schema_files.py`.
- `tools/migrations/check_migrations.py`.
- AI tests: `modules/ai-runtime/test` (evaluate, gateway, providers, rules), `modules/agent-runtime/test` (agent, adversarial).

None were run for this work, so there is no baseline result and no pre-existing failure list. Phase 14 adds no test files. It
edits `modules/identity-access/test/catalogue-parity.test.ts` only to include the new migration.
