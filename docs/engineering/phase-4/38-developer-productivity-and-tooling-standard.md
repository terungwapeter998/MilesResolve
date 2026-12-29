# Developer Productivity and Tooling Standard

| Field | Value |
|---|---|
| Document ID | P4-D38 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

- **Commands.** `npm ci --ignore-scripts`; `npm run verify` (about 17 s locally); `npm run verify:py` (workflow and migration checks); `python -m unittest discover -s tools/<ci|migrations|release>/tests`; the two PostgreSQL suites (about 36 s and 39 s) and `scan_secrets.py` before pushing security-relevant changes. The PR template lists them.
- **Discoverability.** Ownership: `CODEOWNERS` and doc 02. Architecture: `docs/phase-2`. Decisions: the ADR registers and doc 46 of Phase 3. Where to start: doc 03 (bootstrap).
- **Templates.** Pull request template (classification, impact, evidence, rollback). ADRs follow the Phase 2 record format.
- **Feedback speed.** Fast checks (types, unit, architecture, linters: about 20 s) are one command; slow checks run on their own CI jobs in parallel. No gate is removed or sampled to go faster.
- **What was deliberately not added:** pre-commit hooks (bypassable, would create false comfort), a formatter or linter (each is a dependency needing doc 19), a task runner beyond npm scripts, test-selection logic, remote build caches.
- **Debugging.** Each suite prints named cases and the raw reason for a failure. Hazard cases are labelled so a reader does not mistake them for guarantees.
- **Known friction:** Windows needs the PostgreSQL server binaries on the path or in `C:\Program Files\PostgreSQL`; the secret scanner needs a git repository; symlink and junction tests need permission to create a junction.
