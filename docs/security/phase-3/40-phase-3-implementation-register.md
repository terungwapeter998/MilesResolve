# Phase 3 Implementation Register

| Field | Value |
|---|---|
| Document ID | P3-D40 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

All changes are uncommitted at time of writing. Each followed the directive: finding, invariant, smallest change, verification.

| Item | Path | Finding | Verification | Status |
|---|---|---|---|---|
| Tenant isolation fixture and tests | security/tests/rls/ | F07-F10, F13, F14 | 47 cases pass, PostgreSQL 16.6 | VERIFIED IMPLEMENTATION (test fixture) |
| Secret scanner | security/tools/scan_secrets.py | F03 | Self-test seeds 5 secrets; history 0 findings; worktree 0 findings | IMPLEMENTED |
| CI workflow | .github/workflows/security.yml | F03, regression control | Never run | IMPLEMENTED, NOT VERIFIED |
| Ignore rules | .gitignore | F03 | Inspection | IMPLEMENTED |
| Reporting policy | SECURITY.md | F04 | Inspection | IMPLEMENTED |
| Documents | docs/security/phase-3/ | All | Link and field checks (41) | PROPOSED |
| M-TC1 token library | libs/tenant-context/src, test | F07 (ADR-030) | 25 unit tests pass, node 24.19.0, 2026-12-20; mutation check showed the app-setting guard is tested | IMPLEMENTED; now type-checked and run in CI config (Phase 4 IMP-01, IMP-04), not yet run on GitHub |
| M-TC1 database verification | libs/tenant-context/sql/001_signed_tenant_context.sql; security/tests/rls/run_signed_context_tests.py, mint_token.mjs | F07 (ADR-030) E-1 | 38 cases (36 tests, 2 hazards), 0 failed, three consecutive runs; two seeded mutations (signature check skipped: 4 failures; NULL instead of raising: 6 failures) were caught and removed | VERIFIED IMPLEMENTATION (reference schema, one machine); E-2 to E-6 not run |

**Not implemented, on purpose:** product code, schema, authentication, any change to approved Phase 0 to 2 text, and the workstation database setting (outside the repository; owner action). ADR-030 was approved as baseline on 2026-12-20 (46) but is not implemented.
