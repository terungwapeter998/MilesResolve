# Test and Verification Architecture

| Field | Value |
|---|---|
| Document ID | P4-D16 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Classes and stages

| Class | Stage in CI | Required for merge | Exists |
|---|---|---|---|
| Unit, domain invariant | `verify` | yes | 25 tests (library) |
| Architecture fitness | `verify` | yes | 14 tests plus a check on the real map |
| Governance tooling (workflow, migration, release, evidence) | `verify` | yes | 49 tests |
| Static (types) | `verify` | yes | clean |
| Database, tenant isolation, migration | `tenant-isolation` | yes | 47 + 38 cases on real PostgreSQL |
| Security scans | `secrets` | yes | pattern-based |
| API contract, end-to-end, performance, load, resilience, AI evaluation, deployment smoke | later stages | when the application exists | none |

## Rules

- **Isolation:** every database test creates its own cluster, database and roles in a temporary directory and destroys them. Tests must not touch a developer database. Tenants in tests are synthetic UUIDs.
- **Quality:** a test names the change that would break it. Hazard tests are labelled and pass only when a known weakness is reproduced. New rules need one failing seeded case (ADR-029) and, for code, a mutation check.
- **Flaky tests:** a failure is never retried until it passes. Observed flake (a 1 s token lifetime) was fixed by removing the timing sensitivity. Quarantining a security or isolation test is prohibited without a dated exception (doc 39). A flaky governance test blocks merge until fixed.
- **Skipped tests:** `tools/ci/check_no_skips.py` fails the build on skip, todo, expected-failure or `.only` markers in test files (SK-01), because the runners exit 0 on them. It found a real skip in the architecture tests when first run, now replaced by a failing path.
- **Coverage:** no threshold until a baseline is measured; a percentage is not proof of correctness.
- **Test selection:** none; all suites run on every pull request. Selection would need proof that it cannot skip a security or architecture check.
- **Evidence:** `evidence.json` per run with commit, run id, runner image and toolchain; local runs are recorded in 43.
