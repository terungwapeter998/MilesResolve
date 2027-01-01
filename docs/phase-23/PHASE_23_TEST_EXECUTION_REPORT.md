# Phase 23: test execution

Windows 11, Node 24, PostgreSQL 16, throwaway clusters. Testing was stopped on the owner's instruction on
2026-12-31.

| Run | Result | Still current? |
|---|---|---|
| `npm run typecheck` | pass | **no**: code changed after (a rename, metrics) |
| configuration and permission-parity unit tests | 18/18 | rename and metrics came after |
| `node tools/architecture/check-deps.mjs` | 6 violations, then renamed | **not re-run** |
| `python tools/ci/check_sql_ownership.py` | 0 violations, 137 files | before the migration edits |
| `npm run test:unit` | 387/390 before Phase 23 code; the 3 failures fixed | full suite not re-run |
| `npm run test:arch` | 16/17 | 1 failure kept, see security report |
| `run_configuration_tests.py` | 22/22 | metrics policy and grants came after |
| `run_rls_tests.py` | 47/47 | as above |
| `run_tenant_registry_tests.py` | 51/51 | as above |
| `run_data_integrity_tests.py` | stopped, no result | |
| console, identity, event, workflow, authorization, ledger, support suites | not run | |
| browser test of the screen | not run | |
| `npm run verify` | not run | |
