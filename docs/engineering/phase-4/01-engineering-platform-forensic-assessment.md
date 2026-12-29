# Phase 4 Engineering Platform Forensic Assessment

| Field | Value |
|---|---|
| Document ID | P4-D01 |
| Version | 0.1 |
| Status | PROPOSED — read-only baseline; nothing in it is approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## 1. Baseline identity

| Item | Observed value | Evidence |
|---|---|---|
| Starting commit | `c06824cae4f79d3019d44b92945c2d4058462c08` (`main`, equals `origin/main`) | `git rev-parse HEAD`, `git ls-remote origin` |
| Remote | `https://github.com/terungwapeter998/milesresolve.git` | `git remote -v` |
| Branches | `main` only, local and remote | `git branch -a -vv` |
| Tags | `constitution-v1.1`, `constitution-v1.2`, both annotated, both on the remote | `git ls-remote --tags origin` |
| Commits | 11; 1 by GitHub (signature status `E`: could not be checked), 10 unsigned | `git log --format=%G?` |
| Working tree | **Dirty at start of this phase:** 10 modified and 6 untracked paths from Phase 3 follow-ups and milestone M-TC1 (uncommitted, not pushed). Preserved; nothing overwritten, nothing committed by this phase | `git status -s` |
| Repository protections | **UNKNOWN.** `gh auth status`: not logged in; settings unreadable (carries SEC-F01) | `gh auth status` |

## 2. Toolchain observed (local workstation, Windows 11)

Node 24.19.0, npm 11.17.0, pnpm 11.1.3 (unused), Python 3.12.10, PostgreSQL client 16.6 and server 16 binaries, Git 2.55.0, Docker 29.6.1 (daemon not running), gh 2.98.0, Trivy 0.70.0 (installed, not used by CI), OpenSSL 3.5.7, TypeScript compiler 6.0.3 (installed, not used). CI: `ubuntu-24.04` hosted image with unpinned Python 3 and PostgreSQL; **versions on the runner are UNKNOWN, CI has never run.**

## 3. Repository topology

Single repository; documentation (`docs/`), security verification (`security/`), one CI workflow (`.github/workflows/security.yml`) and, since M-TC1, one library `libs/tenant-context/` (TypeScript, no dependencies, plus a SQL migration). No Dockerfile, Compose file, Terraform, lockfile, dependency manifest other than the library's `package.json`, CODEOWNERS, PR template, dependency-update configuration, `.editorconfig` or `.gitattributes`. Phase 2 approved a modular monolith (ADR-001); no application modules exist yet, so no module map can be checked.

## 4. Findings

Severity uses the Phase 3 method (01 in `docs/security/phase-3`). Status values: OPEN, PARTIAL.

| ID | Domain | Evidence | Existing | Expected | Gap and impact | Treatment | Verification | Status |
|---|---|---|---|---|---|---|---|---|
| E-F01 | Repository governance | `gh auth status` | Unknown | Protected `main`, required checks, review | Cannot tell if anyone can force-push or bypass CI. High (security, integrity) | Owner runs 45 in Phase 3; then read settings back with `gh api` | `gh api .../branches/main/protection` | OPEN, owner action |
| E-F02 | Review governance | No CODEOWNERS, PR template | None | Owner approval on security paths, change metadata | Security-sensitive paths (`security/`, `.github/`, `libs/`) unreviewed by rule. Medium | Add CODEOWNERS and template. With one administrator, code-owner review blocks self-merge (SEC-F06) | File present; host enforces (needs E-F01) | OPEN |
| E-F03 | CI coverage | `security.yml` has two jobs: secret scan, RLS suite | Covers Phase 3 harness | Also run M-TC1 unit tests and signed-context suite | New product code (`libs/tenant-context`) is **not run by CI**. Medium; a regression would merge unseen | Add a job; pin Node | Negative test on a branch | OPEN |
| E-F04 | CI never executed | No run history readable; `gh` unauthenticated | Workflow written | Evidence of a green run | Workflow syntax valid (YAML parses) but never executed; Linux behaviour of the PostgreSQL discovery unproven; Docker unavailable locally | Push a branch, read the run | `gh run list` | OPEN, owner action |
| E-F05 | CI hardening | `security.yml` | Top-level `permissions: contents: read`; checkout pinned to SHA `11bd7190…` (checked: equals tag v4.2.2 on `actions/checkout`); `persist-credentials: false`; no `pull_request_target`, no secrets, no interpolation of untrusted input | Also `timeout-minutes`, `concurrency`, explicit job permissions, pinned runner behaviour | Missing timeouts and concurrency; `push` and `pull_request` both trigger on every branch (duplicate runs). Low | Tighten | Workflow lint, run | PARTIAL (good baseline) |
| E-F06 | Toolchain drift | Section 2 | None pinned | Declared versions used locally and in CI | Local Node 24.19.0 vs unspecified runner; local PostgreSQL 16.6 vs runner unknown. `libs/tenant-context` now declares `engines.node >= 24`; only 24.19.0 was tested. Medium | Pin Node and PostgreSQL major in CI; record in 13 | CI run shows versions | OPEN |
| E-F07 | Type checking | TypeScript 6.0.3 installed; no `tsconfig`, no typecheck step | Code runs through Node type stripping, which does not check types | `tsc --noEmit` as a gate | Type errors are invisible to tests. Medium | Add `tsconfig` and gate; needs TypeScript as a pinned dev dependency (ADR needed for first dependency, SR-11) | `tsc` fails on a seeded error | OPEN |
| E-F08 | Line endings | `core.autocrlf=true`; git warns "LF will be replaced by CRLF"; no `.gitattributes`/`.editorconfig` | Indexed files are LF | Declared policy | Silent per-machine byte differences; risk to hashing, scanning and reproducibility on Windows. Low-Medium | Add `.gitattributes` (`* text=auto eol=lf`) and `.editorconfig` | `git ls-files --eol` shows no w/crlf | OPEN |
| E-F09 | Commit integrity | `git log %G?`: 10 unsigned | Identity consistent, unsigned | Signed commits where justified | No cryptographic authorship. Medium; carries SEC-F02 | Owner decision on signing, then require | `git log --show-signature` | OPEN |
| E-F10 | Dependency governance | No lockfile; `libs/tenant-context` has zero third-party dependencies | Nothing to pin | Lockfile, scanning, update policy before the first dependency (FF-11) | Positive today: no supply-chain exposure from packages. Becomes a gap on the first dependency | Define policy in 19 before adding any | Policy exists before first dependency | PARTIAL |
| E-F11 | Architecture enforcement | Phase 2 FF-01 to FF-04, FF-06, FF-10, FF-11 assigned to Program I Phase 4 | FF-10 partly (secret scan); others none | Checks running in CI | No module code exists, so FF-01 to FF-04 and FF-06 cannot be exercised yet; implementing them now would test nothing. Medium | Build the checker and its negative tests against a fixture module graph; enable on real modules | Seeded violation fails | OPEN |
| E-F12 | Migration engineering | `libs/tenant-context/sql/001_*.sql`; applied only by a test harness | No runner, ledger, ordering control or rollback story | ID, ordering, checksum, compatibility note, recovery plan (Law 11) | Only one migration, but no mechanism; tenant-affecting and uses a definer function. High once product schema exists | Standard in 25 and 26 before the first product table | Migration test on real PostgreSQL | OPEN |
| E-F13 | Build and release | No build, artifact, SBOM, provenance, signing, registry, deployment | None, correctly (nothing to ship) | Per Laws 3, 8, 9 | Nothing to release; any claim of these controls would be false. Informational | Design now, implement with the first artifact | n/a | NOT APPLICABLE YET |
| E-F14 | Environment and infrastructure | No IaC, containers or environments. Workstation PostgreSQL listens on all interfaces (SEC-F05); owner fix in Phase 3 doc 45 not yet confirmed | None | Separation, no production reachability from development | Developer machine only; no production exists. Low | Owner fix | `netstat -ano` | OPEN, owner action |
| E-F15 | Test infrastructure | Three suites: RLS (47 cases), signed context (38), library unit (25); runner commands differ; no common entry point | Each passes locally | One documented command per class; evidence attributable to a commit | Results are not recorded per commit. Medium | Single `make`-free task entry (decide in 13), CI evidence upload | Run from clean checkout | OPEN |
| E-F16 | Evidence retention | CI uploads no artifacts; logs only | None | Retained, attributable evidence (Law 13) | Run logs expire under GitHub defaults; unknown. Low | Define in 37 | n/a | OPEN |

## 5. Commands executed (all read-only)

`git rev-parse HEAD`, `git status -s`, `git branch -a -vv`, `git tag -l -n1`, `git ls-remote origin`, `git ls-remote --tags origin`, `git ls-remote https://github.com/actions/checkout refs/tags/v4.2.2`, `git log --format=%G?`, `git config`, version queries for the tools in section 2, `gh auth status`, a file search for lockfiles, container, IaC, ownership and update-automation files (none found), a YAML parse of `security.yml`. Phase 3 suites were re-run during M-TC1 (results in 41 of Phase 3, not repeated here).

## 6. Limits and unverified assumptions

GitHub-side settings, Actions history, secrets, environments and permissions: not readable. Runner image contents: UNKNOWN. No penetration of the pipeline performed. No deployment target exists, so Gates 15 to 18 can only be design work now.

## 7. Status after the first implementation increment (2026-12-20)

The table in section 4 is the baseline and is not edited. Current state, with evidence in 42 and 43. Nothing below has run on GitHub.

| ID | Status now | Basis |
|---|---|---|
| E-F01 | OPEN, owner action | unchanged |
| E-F02 | IMPLEMENTED, enforcement NOT VERIFIED | `.github/CODEOWNERS` and PR template added. Code-owner review is deliberately not required until a second person exists; GitHub enforcement depends on E-F01 |
| E-F03 | IMPLEMENTED, NOT VERIFIED on GitHub | `security.yml` now runs both Phase 3 suites, the library tests, type check, architecture tests and checks, workflow linter |
| E-F04 | OPEN, owner action | unchanged |
| E-F05 | IMPLEMENTED; linter VERIFIED locally | Per-job permissions, timeouts, concurrency, push limited to `main`; `tools/ci/check_workflows.py` fails on the old workflow and passes the new one; 4 seeded mutations caught |
| E-F06 | PARTIAL | Node pinned to 24.19.0 in CI via a SHA-pinned action. Python, PostgreSQL and runner image versions are printed in the log, not pinned |
| E-F07 | VERIFIED locally | `tsc --noEmit` found two real errors in existing tests (fixed, not suppressed); a seeded error exits 2 |
| E-F08 | IMPLEMENTED | `.gitattributes`, `.editorconfig`; all 138 tracked files are `i/lf`. Not tested from a fresh Windows checkout |
| E-F10 | PARTIAL | ADR-P4-01 approved on the owner's go-ahead; 3 packages in the lockfile (`typescript` 6.0.3, `@types/node` 24.19.5, transitive `undici-types` 7.24.6), `ignore-scripts`; `npm audit`: 0 vulnerabilities. Dependency policy (doc 19) still unwritten |
| E-F11 | PARTIAL | Checker for FF-01, FF-02, FF-03/04 (mechanism), FF-06 verified on fixtures and by 5 mutations. **0 real modules exist, so on the real repository it checks nothing.** FF-03/FF-04 entries cannot be written until subsystem module names are registered |
| E-F12 | OPEN | no migration runner or standard yet |
| E-F15 | PARTIAL | `npm run verify` is one entry point for the TypeScript side; the two PostgreSQL suites and the Python tools are separate commands |
| E-F16 | OPEN | no evidence retention policy |
| E-F17 (new) | OPEN, Low | `security/tools/scan_secrets.py --worktree` raises a Python traceback (exit 1) outside a git repository. It fails closed, but it cannot be run on an exported tree |
| E-F18 (new) | OPEN, Medium | The signed-context suite needs the `pgcrypto` extension and the PostgreSQL 16 server binaries on the Linux runner; assumed from the Ubuntu package layout, not verified |

## 8. Facts read from GitHub's public API (2026-12-20, no authentication needed because the repository is public)

| Fact | Value | Effect |
|---|---|---|
| Visibility | `private: false`, public | **All Phase 3 security design documents, the gap and risk registers (including the single-administrator risk) are publicly readable.** Owner to confirm this is intended. Classic branch protection is available at no cost |
| `main` protection | `protected: false`; required checks `enforcement_level: off`, none listed | **E-F01 is now an observed fact: `main` is unprotected.** Force-push, direct push and deletion are not blocked by the host. Was UNKNOWN |
| Actions history | 1 run: workflow `security`, event `push`, branch `main`, head `c06824c`, id 50677988000, started 2026-12-20T20:47:46Z, **success** | **E-F04 partly closed.** The previous workflow (jobs `secrets` and `tenant-isolation`) ran on `ubuntu-24.04` and passed: the 47-case isolation suite ran green on Linux, so PostgreSQL discovery and `initdb` work there. Not yet shown on GitHub: the signed-context suite (needs `pgcrypto`), `setup-node`, the `verify` job, the rewritten workflow |
| Branch `phase-4-first-increment` | pushed (3 commits, head `eeeeaa5`) | **No CI run will start for it**: the rewritten workflow runs on `pull_request` and on `push` to `main` only. A pull request must be opened (or the branch pushed to `main`, which is not recommended while unprotected) |
