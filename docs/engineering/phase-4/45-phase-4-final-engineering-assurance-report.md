# Phase 4 Final Engineering Assurance Report

| Field | Value |
|---|---|
| Document ID | P4-D45 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude). Self-assessed; not independent (doc 44) |
| Created | 2026-12-20 |
| Evidence cut-off | 2026-12-20 22:10 UTC |

Claim vocabulary used throughout: **Designed** (written down), **Approved** (the Project Owner approved it), **Implemented** (it exists in the repository), **Executed** (it ran), **Verified** (a test or experiment showed it works, scope stated), **Not verified**. Nothing in this phase has been executed on GitHub except the Phase 3 workflow that predates it.

## 1. Executive engineering assessment

A real, small verification platform exists and works locally: type checking, an architecture-boundary checker, workflow, migration, release and skipped-test checkers, two real-PostgreSQL isolation suites, a reproducible package digest, an SBOM, a manifest validator that refuses an unapproved release, and an evidence recorder. These were built test-first, mutation-checked, and attacked once by their author, which found seven defects that were fixed. **The platform does not yet enforce anything on the host:** `main` is observably unprotected, the rewritten workflow has never run on GitHub, and nothing can be released or deployed, by design. **Disposition: C. ENGINEERING PLATFORM NOT ESTABLISHED** (section 32 gives the conditions that would move it to B).

## 2. Starting repository identity

`main` at `c06824cae4f79d3019d44b92945c2d4058462c08`, equal to `origin/main`, 11 commits, 10 unsigned, one branch, repository public. Working tree was dirty (Phase 3 follow-ups and M-TC1) and was preserved. Work is on branch `phase-4-first-increment` (pushed head `9ed180e`; local head `0aaffd2`; further changes uncommitted until committed with this report). Source: doc 01. Status: Verified (git output).

## 3. Predecessor phase verification

Doc 08. Phase 2 decisions (ADR-001, 017, 019, 027) approved; ADR-002 and ADR-030 approved by the owner 2026-12-20; ADR-008, 014, 015 proposed; Phase 3 is PROPOSED and unreviewed; the Phase 2 pre-implementation prerequisites were unmet and waiver W-1 (closed 2026-12-20) covered M-TC1 only. Status: Verified by reading the registers; approval of Phase 3 is **Not obtained**.

## 4. Forensic investigation scope

Read-only first stage (doc 01) covered repository, toolchain, workflow, tests, dependencies, migrations, infrastructure and GitHub facts available through the public API. **Not readable:** GitHub settings, secrets, environments and Actions permissions (the CLI is not signed in). Docs 02 to 07 hold the detail.

## 5. Existing repository architecture

Documentation, one TypeScript library (`libs/tenant-context`), one SQL migration, three Python security tools, the isolation suites, and CI. No application, services, modules, containers, IaC or deployment. Doc 02. Verified.

## 6. Toolchain assessment

Node 24.19.0 pinned in CI and in `engines`; TypeScript 6.0.3 strict and `@types/node` 24.19.5, exact, lockfile, no install scripts (ADR-P4-01, approved on go-ahead). Python and PostgreSQL versions are not pinned in CI (E-F06 partly open). Doc 03, 13. Implemented; Verified locally.

## 7. Repository governance assessment

Policy designed (doc 11); `.gitattributes`, `.editorconfig`, CODEOWNERS, PR template implemented. **Branch protection: Not enforced (observed `protected: false`).** Code-owner review deliberately off with one administrator. Commit signing undecided. Docs 11, 12.

## 8. Build system assessment

No compile step; the artifact is `npm pack` of the library: 4 files, 4,182 bytes, SHA-256 `b548c627…`. Identical across a different path and file times, in the working tree and in a fresh clone of `0aaffd2`; a one-line change altered it. Classification: **bit-for-bit reproducible for this package on this machine; not verified across OS, npm version or runner.** An earlier digest differed only because two files had CRLF endings. Doc 14. Verified (limited).

## 9. Test infrastructure assessment

25 unit, 15 architecture, 27 CI-tooling, 19 migration, 15 release tests; 47 RLS cases and 38 signed-context cases on real PostgreSQL; all pass locally (doc 43). Skips are now a build failure. Hazard cases are labelled. Doc 16. Verified locally; **new suites not executed on GitHub**.

## 10. CI/CD architecture

Workflow with jobs `secrets`, `tenant-isolation`, `verify`; stages designed A to I, of which A to G exist in part and H, I do not. Doc 17. Implemented; **Not executed**.

## 11. Workflow security assessment

SHA-pinned actions, per-job permissions, timeouts, concurrency, `persist-credentials: false`, no `pull_request_target`, no secrets. Rules WF-00 to WF-09 pass the workflow and fail seeded violations; the old workflow produced four violations. **Not verified: GitHub-side settings** (default token permissions, fork approval, allowed actions). Doc 18. Verified at file level.

## 12. Dependency governance assessment

0 runtime dependencies, 3 development packages; `npm audit` 0; lockfile tamper and install-script attacks stopped. Policy designed (doc 19); update automation not configured; licence policy undecided. Verified (3 packages); Policy not approved.

## 13. Software supply-chain assessment

Threat model of 13 scenarios (doc 24); the highest current exposures are a compromised developer account and a malicious pull request, both reduced mainly by applying branch protection. Designed; partly tested (doc 40).

## 14. SBOM and provenance results

CycloneDX SBOMs exist for the package (0 third-party components) and for the tooling (3 packages); generated by hand, not in CI, not signed. **Provenance: Not implemented. No SLSA level is claimed.** Docs 20, 21.

## 15. Artifact signing and verification results

**Not implemented.** Keyless attestation proposed (doc 22, ADR-P4-02). The validator refuses a production manifest without a signed status, which is tested but exercises no real signature.

## 16. Database migration engineering assessment

Linter MG-01 to MG-08 (19 tests) passes migration 001, which now carries a truthful header including `recovery: forward-only`. Bypasses through `DO` blocks and `EXECUTE` were found and closed. No runner, ledger or lock; no product schema; per-tenant backfill tooling not built. Docs 25, 26. Verified on one migration.

## 17. Infrastructure-as-code assessment

None exists; standard designed (doc 27); ADR-008 unapproved. Not verified.

## 18. Configuration governance assessment

`.env.example` (names only) and a standard (doc 28). No code reads configuration, so no validation exists. Not verified.

## 19. Environment separation assessment

Local and automated-test environments exist; staging and production do not and are not created speculatively. Standard designed (doc 30). Not verified.

## 20. Release management assessment

Versioning and manifest rules implemented in `validate_manifest.py` (15 tests); the real candidate for `0.1.0` is **refused** (0 approvals, no tag). Approvals bind to a commit; exceptions expire. No release workflow. Doc 31. Verified (validator only).

## 21. Deployment authorization assessment

No deployment path, credential or environment exists; preconditions designed (doc 32). **Production deployment is not authorised and not possible.** Not verified.

## 22. Recovery and rollback assessment

Designed per failure type (doc 34). Nothing deployed, so no rollback or restore drill has run; ADR-027 requires one before real data. Not verified.

## 23. Multi-tenant regression enforcement assessment

Both PostgreSQL suites (85 cases) are CI jobs; both pass locally; the earlier suite passed on GitHub (run 50677988000); the signed-context suite has **not** run there (needs `pgcrypto`, E-F18). Reference schema only; experiments E-2 to E-6 of ADR-030 (real PgBouncer, performance, Ed25519) not run. No tenant-count ceiling appears in any tool (searched). Verified locally.

## 24. Engineering evidence assessment

`evidence.json` per run (allow-listed fields, refuses without a full commit SHA); 90-day artifact retention; durable results copied to doc 43. Not signed; the repository history is rewritable until `main` is protected. Doc 37. Implemented; not executed on GitHub.

## 25. Adversarial pipeline test results

42 scenarios (doc 40): 26 tested, 4 partly tested, 5 unprotected, 7 not verified. Two experiments run today: install script blocked; tampered lockfile rejected. Self-review found seven defects in four controls plus one missing control, all fixed (doc 44). Executed; **not independent**.

## 26. Implemented changes

Docs 42 IMP-01 to IMP-19: toolchain and type checking, architecture checker, workflow linter, skip checker, migration linter, release validator, reproducibility check, evidence recorder, hardened workflow, repository files, `.env.example`, SBOMs, candidate manifest, 47 documents.

## 27. Deferred changes

Provenance, signing, registry, release and deployment workflows, container, IaC, configuration validation, environments, recovery drills, observability: deferred because nothing exists to apply them to. Writing code that tests nothing would be false assurance.

## 28. Blocked changes

Branch protection and required checks; the first GitHub run; commit-signing decision; code-owner review; stale-review dismissal. All wait for owner terminal or browser action (Phase 3 doc 45).

## 29. Unresolved risks

Open weaknesses O-1 to O-10 in doc 44. The largest: unprotected `main` and a never-run workflow (O-1, O-2), a single person acting as author, reviewer and approver (O-6), and a public repository exposing security documents (O-8).

## 30. External dependencies

Owner: `gh auth login`, open the pull request, apply protection, confirm the repository may be public, decide commit signing. Second trusted administrator (SEC-F06). Independent reviewer (Gate 18 and Gate 22). Legal review of jurisdiction and retention. Decisions on ADR-008, 014, 015. The agent cannot supply any of these.

## 31. Independent review findings

**None. No independent review has occurred.** Doc 44 is a self-adversarial review. Gate 22 is **NOT MET**.

## 32. Exit-gate results

Result words: PASS, CONDITIONAL PASS (works locally or on fixtures; a stated condition remains), NOT MET (the gate's requirement is not satisfied), NOT VERIFIED (cannot be shown to be met or not).

| Gate | Result | Basis |
|---|---|---|
| 1 Predecessor authority | CONDITIONAL PASS | Doc 08; Phase 3 unapproved by independent review |
| 2 Repository integrity | PASS | Doc 01, 02: identity, branch, commit, working tree preserved |
| 3 Repository governance | NOT MET | Defined (doc 11) but `main` observed unprotected |
| 4 Architecture enforcement | CONDITIONAL PASS | Checker verified on fixtures; 0 product modules |
| 5 Developer environment | CONDITIONAL PASS | Documented, worked in a clean clone; one machine |
| 6 Toolchain governance | CONDITIONAL PASS | Node and packages pinned; PostgreSQL and Python not pinned in CI |
| 7 Build integrity | CONDITIONAL PASS | Package digest reproducible locally; no CI build |
| 8 Test verification | CONDITIONAL PASS | Tests and evidence exist; not run on GitHub |
| 9 CI/CD security | CONDITIONAL PASS | Linter-clean workflow; host settings unknown; not run |
| 10 Dependency governance | CONDITIONAL PASS | 0 runtime dependencies, policy written; licence policy and update automation open |
| 11 Supply-chain assurance | NOT MET | SBOM exists; provenance and signing not implemented |
| 12 Database release safety | CONDITIONAL PASS | Linter and real-database suites on migration 001; no runner |
| 13 Infrastructure governance | NOT VERIFIED | Standard only; no infrastructure |
| 14 Configuration governance | NOT VERIFIED | Standard only; no validation code |
| 15 Artifact integrity | NOT MET | Digest bound to a commit in a candidate manifest, but no controlled-build evidence |
| 16 Release authorization | CONDITIONAL PASS | Validator enforces and refuses; no protected environment or release workflow |
| 17 Deployment verification | NOT VERIFIED | Defined; nothing deployed |
| 18 Recovery engineering | NOT VERIFIED | Defined; nothing tested |
| 19 Multi-tenant security regression | CONDITIONAL PASS | 85 cases in CI; new suite not run on GitHub; reference schema only |
| 20 Engineering evidence | CONDITIONAL PASS | Recorder tested; not run on GitHub |
| 21 Adversarial pipeline testing | CONDITIONAL PASS | Scenarios tested or classified unverified (doc 40); not independent |
| 22 Independent engineering review | NOT MET | None occurred |

Totals: PASS 1, CONDITIONAL PASS 13, NOT MET 4, NOT VERIFIED 4.

**Overall disposition: C. ENGINEERING PLATFORM NOT ESTABLISHED.** The controls that exist are sound where tested, but the host does not enforce them (Gate 3) and no release evidence chain exists (Gates 11, 15). Production deployment readiness is **not** claimed; passing CI would not establish it. No supply-chain certification and no SLSA level is claimed.

**What moves it to B (CONDITIONAL ENGINEERING PLATFORM):** a green GitHub run of `secrets`, `tenant-isolation` and `verify` on a pull request (settles Gates 8, 9, 19, 20), then branch protection requiring those three checks (settles Gate 3). Gates 11, 13 to 15, 17, 18 and 22 would remain open and must be stated as conditions, not omitted.

## 33. Phase 5 readiness recommendation

**Phase 5 should not start until `main` is protected and the three checks have run green on GitHub.** Those are small owner actions and make everything built afterwards enforceable. Phase 5 work must still obey the standing limits: no real personal data (SR-06), no production deployment, no module code that bypasses the architecture checker. Items to carry into Phase 5: register the first modules in `module-map.json` (so FF-01 to FF-06 verify the product), run ADR-030 experiments E-2 to E-6, build the migration runner with a ledger and advisory lock, and implement attestation and signing when the first release workflow is written. Independent review of Phases 1 to 4 is required before production and cannot be replaced by this report.
