# Phase 4 Implementation Register

| Field | Value |
|---|---|
| Document ID | P4-D42 |
| Status | PROPOSED; all work uncommitted at time of writing |
| Created | 2026-12-20 |

Status words: IMPLEMENTED (exists), VERIFIED (a test or run shows it works, scope stated), PARTIALLY IMPLEMENTED, DEFERRED, BLOCKED. Nothing here is verified on GitHub: no workflow has run there.

| ID | Finding | Item and files | Verification | Status | Remaining risk |
|---|---|---|---|---|---|
| IMP-01 | E-F07, E-F10 | ADR-P4-01; `package.json`, `package-lock.json`, `.npmrc`, `tsconfig.json`, `.gitignore` (node_modules) | `npm ci --ignore-scripts` from a clean copy; `npm audit` 0 vulnerabilities; seeded type error exits 2; found and fixed 2 real type errors | VERIFIED (local) | Registry trusted for 2 packages; no provenance check; update policy (doc 19) unwritten |
| IMP-02 | E-F11 | `tools/architecture/check-deps.mjs`, `architecture/module-map.json`, tests | 14 tests; 5 mutations each caught | VERIFIED on fixtures; PARTIALLY IMPLEMENTED for the product (0 modules; FF-03/04 entries not writable yet) | Checker proves nothing about the product until modules exist; aliases unsupported |
| IMP-03 | E-F05 | `tools/ci/check_workflows.py`, `tools/ci/tests/` | 14 tests; 4 mutations caught; flagged the old workflow's 4 gaps; passes the new one | VERIFIED (local, file level) | Line-oriented reader; does not check GitHub's settings |
| IMP-04 | E-F03, E-F05, E-F06 | `.github/workflows/security.yml` rewritten: per-job permissions, timeouts, concurrency, `push` on `main` only, Node 24.19.0 via SHA-pinned `setup-node` v6.5.0, new `verify` job, M-TC1 suites in CI | YAML structure read by the linter; the same commands pass locally | IMPLEMENTED, NOT VERIFIED on GitHub | Runner PostgreSQL layout and `pgcrypto` assumed (E-F18); setup-node SHA taken from `git ls-remote` and not independently audited |
| IMP-05 | E-F08 | `.gitattributes`, `.editorconfig` | `git ls-files --eol`: 138 of 138 `i/lf`; no unintended modifications in `git status` | IMPLEMENTED | Fresh Windows checkout not tested |
| IMP-06 | E-F02 | `.github/CODEOWNERS`, `.github/pull_request_template.md` | Inspection | IMPLEMENTED, enforcement NOT VERIFIED | Code-owner review stays off until a second person exists (SEC-F06) |
| IMP-07 | E-F15 | `npm run verify` (typecheck, unit, architecture tests and check) | Ran locally and in a clean copy | PARTIALLY IMPLEMENTED | PostgreSQL suites and Python tools remain separate commands |
| IMP-08 | E-F11 | Phase 2 FF-10 (secrets) | Scanner exists; now also scans the worktree in CI | PARTIALLY IMPLEMENTED | Never run on GitHub; scanner needs a git repository (E-F17) |
| IMP-09 | E-F12, E-F13, E-F14, E-F16 | Migrations, build, SBOM, provenance, signing, registry, IaC, environments, deployment, evidence retention | none | DEFERRED: nothing to ship or deploy; claiming controls would be false | Revisit with the first artifact |
| IMP-10 | E-F01, E-F04, E-F09 | Branch protection, first CI run, commit signing | none | BLOCKED on owner actions (`gh auth login`, opening the pull request, doc 45 of Phase 3). Owner approved all four follow-ups (46 D-8); `main` observed unprotected (01 section 8); previous workflow observed green on GitHub (run 50677988000) | Repository governance layer still unenforced |
