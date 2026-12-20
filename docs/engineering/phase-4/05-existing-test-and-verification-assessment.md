# Existing Test and Verification Assessment

| Field | Value |
|---|---|
| Document ID | P4-D05 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

| Suite | Class | Command | Count (last run) | Real dependencies | In CI |
|---|---|---|---|---|---|
| Library unit tests | Unit, security | `npm run test:unit` | 25 pass | none | `verify` |
| Architecture checker tests | Architecture | `npm run test:arch` | 14 pass | temp directories | `verify` |
| Workflow linter, evidence, migration, release tests | Governance tooling | `python -m unittest discover -s tools/<ci|migrations|release>/tests` | 15+5, 17, 13 | none | `verify` |
| RLS isolation suite | Database, tenant isolation, adversarial | `python security/tests/rls/run_rls_tests.py` | 47 (34 tests, 13 hazards), 0 failed | throwaway PostgreSQL cluster | `tenant-isolation` (green on GitHub for `c06824c`) |
| Signed-context suite | Database, tenant isolation, adversarial | `python security/tests/rls/run_signed_context_tests.py` | 38 (36 tests, 2 hazards), 0 failed, 3 consecutive runs | cluster plus Node | `tenant-isolation` (not yet run on GitHub) |
| Type check | Static | `npm run typecheck` | clean | none | `verify` |
| Secret scan | Security | `scan_secrets.py` and `--worktree` | 0 findings (291 blobs, 177 files) | git | `secrets` |

## Isolation and state

Each PostgreSQL suite creates its own cluster in a temporary directory on a random loopback port and removes it. No shared mutable state; suites do not run in parallel with each other in CI (steps are sequential). Test data is synthetic. Parallel execution has not been exercised.

## Quality observations (measured, not assumed)

- Hazard tests pass when a known weakness is reproduced, so a green hazard is not a security claim by itself (documented in the test headers).
- Mutation checks were run against the migration (2 mutations), the architecture checker (5), the workflow linter (4), the manifest validator (4, one initially weak) and the wrapper guard (1). Each real defect was caught by at least one test. This is a sample, not a mutation-testing programme.
- One flaky test was found and fixed: a session-level token lifetime of 1 s truncated to whole seconds made a hazard case non-deterministic; it now uses 3 s and a 4 s wait. Three consecutive runs passed afterwards.
- Coverage: not measured; no coverage tool is installed. No threshold is proposed until a baseline exists (a threshold without a baseline is a guess).
- Missing: API, contract, end-to-end, performance, load, resilience, AI evaluation and deployment smoke tests. Nothing exists to test.

Results are attributable to a commit only through `evidence.json` once CI runs; local runs are recorded in 43 with the commit and time.
