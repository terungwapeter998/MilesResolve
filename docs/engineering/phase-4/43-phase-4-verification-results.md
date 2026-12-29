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

## Second increment: full run, 2026-12-20 22:07 UTC, commit `0aaffd2` plus uncommitted work

Run on the author's Windows workstation (Node 24.19.0, PostgreSQL 16). Raw tool output, exit code 0 for each.

| Check | Result |
|---|---|
| `npm run verify` (types, 25 unit tests, 15 architecture tests, check) | 25/25 and 15/15 pass, 0 fail, 0 skipped; architecture: 0 modules, 0 files, 0 violations |
| Workflow linter tests, evidence recorder tests, no-skips tests | 27 pass (OK) |
| Migration linter tests | 19 pass |
| Release validator tests | 15 pass |
| `check_workflows.py`, `check_no_skips.py`, `check_migrations.py` on the real repository | 0 violations each |
| `check_pack_reproducible.py` | digest `b548c62736024cf7c2069cd3cc94f950ad83120a89f9733c2abe2addee52ecf6`, bit-for-bit identical across path and file times (same npm, Node and OS) |
| `npm audit` | found 0 vulnerabilities |
| `scan_secrets.py --worktree` | 218 files, 0 findings |
| `run_rls_tests.py` | 47 cases (34 tests, 13 hazards); 0 failed |
| `run_signed_context_tests.py` | 38 cases (36 tests, 2 hazards); 0 failed |

Durations (local, one machine; no objectives derived): `verify` 17.1 s; RLS suite 35.7 s; signed-context suite 38.5 s; history scan 60.3 s; reproducibility check 8.6 s; tooling tests about 0.6 s each.

## Adversarial experiments run (doc 40)

| Time (UTC) | Experiment | Result |
|---|---|---|
| 22:10 | Local package with a `postinstall` that writes a marker file, installed with `--ignore-scripts` | marker absent; with scripts allowed the marker appeared (valid control) |
| 22:10 | Copy of the real lockfile with the `typescript` integrity value replaced | `npm ci` failed, `EINTEGRITY`, exit 1, nothing installed; untouched lockfile exit 0 |
| earlier today | Mutations of the manifest validator (stale-approval filter removed; expiry check removed) | 2 and 1 test failures respectively |

An `EPERM` cleanup warning from `npm` on Windows appeared during the failed install; it does not change the result.

## Defects found by self-review and fixed

Seven, listed in doc 44 (SR-A to SR-G), each with a failing test first.

## Still not verified

Everything on GitHub for the rewritten workflow; cross-environment reproducibility; any deployment, rollback, provenance, signing or registry behaviour; the independence of any review.
