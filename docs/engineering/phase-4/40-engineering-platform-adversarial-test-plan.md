# Engineering Platform Adversarial Test Plan

| Field | Value |
|---|---|
| Document ID | P4-D40 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Each scenario is classified **TESTED** (an executed test or experiment is cited), **PARTLY TESTED**, **UNPROTECTED (observed)** (the attack would succeed today) or **NOT VERIFIED** (no way to test here, with the reason). These are tests by the author of the controls, not independent attacks (doc 44).

## A. Repository and source control

| # | Attack | Result | Evidence or reason |
|---|---|---|---|
| A1 | Force-push over `main` | UNPROTECTED (observed) | `GET /branches/main` returned `protected: false` on 2026-12-20; not attempted against the live repository |
| A2 | Push to `main` without a pull request | UNPROTECTED (observed) | Same |
| A3 | Merge own change with no review | UNPROTECTED (observed) | No required reviews; accepted risk SR-03 while there is one administrator |
| A4 | Remove or weaken CODEOWNERS in a PR | NOT VERIFIED | Only review catches it; no second reviewer exists |
| A5 | Delete a job from the workflow so the check disappears | NOT VERIFIED | Required checks are matched by name on the host (not configured); the linter validates what is present, not what is missing |
| A6 | Impersonate an author | UNPROTECTED | Commits are not signed (E-F09, owner decision pending) |
| A7 | Move or recreate a release tag | UNPROTECTED | No tag ruleset; no tags exist |
| A8 | Commit a secret | TESTED | Scanner tests and history scan: 0 findings; a seeded secret is detected (Phase 3 doc 41) |

## B. CI workflow

| # | Attack | Result | Evidence or reason |
|---|---|---|---|
| B1 | Unpinned or tag-pinned action | TESTED | WF-01 fails a seeded tag; old workflow produced 4 violations |
| B2 | `pull_request_target` with fork code | TESTED | WF-05 seeded failure |
| B3 | Expression injection through PR title or branch name in `run:` | TESTED | WF-06 seeded failure |
| B4 | Secrets exposed to fork pull requests | TESTED | WF-08 seeded failure; the workflow references no secrets |
| B5 | Over-broad token, missing per-job permissions | TESTED | WF-02, WF-03 seeded failures |
| B6 | Hung job consuming a runner | TESTED | WF-04 seeded failure |
| B7 | Credentials left in the checkout | TESTED | WF-07 seeded failure |
| B8 | A failing gate that stays green via `continue-on-error` | TESTED | WF-09, added after self-review; mutation caught |
| B9 | Hide a bad step in YAML anchors, aliases or flow style | TESTED | WF-00; three seeded cases; the original reader accepted them |
| B10 | Skipped or focused tests make a green run meaningless | TESTED | SK-01; seeded cases for JavaScript and Python; found a real skip in the repository's own tests |
| B11 | Malicious pull request runs code in CI | PARTLY TESTED | Token is read-only and no secrets exist (so little to steal); a malicious PR can still consume minutes and read public data |
| B12 | Compromised hosted runner | NOT VERIFIED | Cannot be tested from here; provenance not implemented |
| B13 | Workflow behaves differently on GitHub than locally | NOT VERIFIED | The rewritten workflow has not run on GitHub (E-F04, E-F18) |

## C. Dependencies

| # | Attack | Result | Evidence or reason |
|---|---|---|---|
| C1 | Install script in a dependency runs code at install | TESTED (2026-12-20 22:10Z) | A local package whose `postinstall` writes a marker file: with `ignore-scripts` the marker was absent; with scripts allowed it was created, so the test can detect a run |
| C2 | Lockfile entry replaced with different content | TESTED | A copy of the real lockfile with the `typescript` integrity value replaced: `npm ci` failed with `EINTEGRITY`, exit 1, nothing installed; the untouched lockfile installed with exit 0 |
| C3 | Version drift through ranges | TESTED (config) | `save-exact=true`; lockfile committed; `npm ci` refuses a mismatched lockfile |
| C4 | Typosquatted or confusable package | NOT VERIFIED | Human review only; 3 packages today |
| C5 | Dependency confusion via another registry | NOT VERIFIED | Single public registry; no private packages exist to confuse |
| C6 | Known vulnerable version | PARTLY TESTED | `npm audit`: 0 vulnerabilities today; the audit is not a required CI check yet |

## D. Artifacts and release

| # | Attack | Result | Evidence or reason |
|---|---|---|---|
| D1 | Replace the artifact after the manifest was written | TESTED | RM-08 digest comparison; a tampered file is rejected; mutation (comparison removed) caught |
| D2 | Release with no approval | TESTED | RM-06; the real candidate manifest is refused |
| D3 | Reuse an old approval for a new commit | TESTED | Approval is bound to the commit; mutation (filter removed) caught by 2 tests |
| D4 | Use an expired or malformed approval exception | TESTED | Expiry check; mutation caught |
| D5 | Production release without provenance, signature or passing tests | TESTED | RM-07; mutation caught |
| D6 | Manifest version differs from tag | TESTED | RM-03 |
| D7 | Non-reproducible build hides a change | PARTLY TESTED | Package digest identical across a different path and file times; a one-line source change changed it. Not tested across machines, OS or the GitHub runner |
| D8 | Forged signature or provenance | NOT VERIFIED | Neither is implemented |
| D9 | SBOM that does not match the artifact | PARTLY TESTED | The first root-level attempt described the wrong thing and was caught by inspection and regenerated in the package directory; no automated check compares SBOM to artifact |

## E. Database and tenant isolation

| # | Attack | Result | Evidence or reason |
|---|---|---|---|
| E1 | Migration drops data or weakens row security | TESTED | MG-03, MG-07; seeded cases for each; hidden in a `DO` block now caught |
| E2 | Dynamic SQL hides a destructive statement | TESTED | MG-08 refuses unreviewed `EXECUTE` |
| E3 | Table without `tenant_id` or with `USING (true)` | TESTED | MG-06, MG-07; plus the isolation catalogue on a real cluster |
| E4 | Forged, expired, wrong-audience, retired-key or swapped-tenant token | TESTED | Signed-context suite, 38 cases (36 tests, 2 hazards) on real PostgreSQL; mutations (signature check skipped; NULL instead of error) caught |
| E5 | Cross-tenant read or write after a code change | TESTED | RLS suite, 47 cases (34 tests, 13 hazards); both suites are CI jobs, not yet run on GitHub for the new one |
| E6 | Module boundary breach, cycle, domain-layer I/O, hidden by symlink | TESTED | `check-deps.mjs`; 15 tests; 5 earlier mutations caught; the symlink case added after self-review. No product modules exist to breach |

## Summary

42 scenarios (A 8, B 13, C 6, D 9, E 6), counted from the tables above. TESTED 26, PARTLY TESTED 4, UNPROTECTED 5 (A1, A2, A3 observed; A6, A7 by absence of a control), NOT VERIFIED 7. The five unprotected rows are closed or reduced by the owner actions in Phase 3 doc 45 plus a decision on commit signing. None of this is independent adversarial testing.
