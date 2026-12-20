# Phase 4 Verification Results (first increment)

| Field | Value |
|---|---|
| Document ID | P4-D43 |
| Status | PROPOSED; interim: only the first increment is covered |
| Created | 2026-12-20 |

Environment: Windows 11, Node 24.19.0, npm 11.17.0, Python 3.12.10, PostgreSQL 16 binaries. **Not Linux, not GitHub Actions.** Times UTC-8.

## Clean-copy run (13:35 onward)

A copy of every file that would be committed (`git ls-files -co --exclude-standard`) was placed in a new empty directory with no `node_modules`, then:

| Command | Result |
|---|---|
| `npm ci --ignore-scripts` | added 3 packages; found 0 vulnerabilities |
| `npm run verify` | typecheck clean; 25 of 25 unit tests; 14 of 14 architecture tests; `architecture: 0 registered module(s), 0 file(s) checked, 0 violation(s)`; exit 0 |
| `python -m unittest discover -s tools/ci/tests` | 14 tests, OK |
| `python tools/ci/check_workflows.py` | 1 workflow, 0 violations |
| `python security/tests/rls/run_rls_tests.py` | 47 cases (34 tests, 13 hazards); 0 failed |
| `python security/tests/rls/run_signed_context_tests.py` | 38 cases (36 tests, 2 hazards); 0 failed |
| `npm audit --audit-level=low` | found 0 vulnerabilities |
| `python security/tools/scan_secrets.py --worktree` | **raised an error (exit 1)**: the copy is not a git repository (E-F17). Run in the real repository it reports 0 findings |

## Negative tests (gates must reject)

| Gate | Seeded condition | Result |
|---|---|---|
| Type check | `export const bad: number = "x"` | exit 2, then removed |
| Signed-context database tests | signature check skipped | 4 failures |
| Signed-context database tests | NULL returned instead of raising | 6 failures |
| Architecture checker | 5 mutations (internals, cycles, opaque imports, domain rule, module resolution) | 2, 1, 1, 1, 3 failures |
| Workflow linter | pin, injection, credentials and `pull_request_target` checks removed | 2, 1, 1, 1 failures |
| Workflow linter on the previous workflow | no permissions or timeouts per job | 4 violations (WF-03, WF-04) |

Seeded conditions were applied to working copies and removed; the tree was restored and re-tested after each.

## GitHub-side facts (public API, 2026-12-20)

Run 50677988000 (event `push`, `main`, head `c06824c`, the previous workflow): jobs `secrets` and `tenant-isolation` both success on `ubuntu-24.04`, including `run_rls_tests.py`. `GET /branches/main`: `protected: false`. Repository `private: false`. The rewritten workflow has **not** run; branch `phase-4-first-increment` was pushed (head `eeeeaa5`) but triggers nothing until a pull request is opened.

## Not verified

GitHub Actions execution of any workflow; Linux behaviour; branch protection and required checks; stale-approval and bypass tests; artifact, SBOM, provenance, signing, migration-runner, deployment and recovery tests (nothing exists to test); build reproducibility (no build artifact; classification NOT VERIFIED); pipeline outage behaviour. Secret scan and `npm audit` are tool results, not independent assurance.
