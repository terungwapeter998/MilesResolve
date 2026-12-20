# Developer Environment and Toolchain Standard

| Field | Value |
|---|---|
| Document ID | P4-D13 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Bootstrap steps and supported versions are in doc 03; they are the standard. Additional rules:

- **One entry point per language.** `npm run verify` (types, unit, architecture tests, architecture check). Python tools run with `python -m unittest discover -s <dir>/tests` and are listed in the PR template. CI invokes the same commands, so local and CI cannot drift in what they run.
- **Formatting and style.** `.editorconfig` (UTF-8, LF, final newline, 2-space indent, 4 for Python); `.gitattributes` forces LF. Measured effect: a package file with CRLF endings produced a different package digest (`eca8fbf9…`) than the LF version in git (`b548c627…`), so line endings are part of reproducibility, not cosmetics. No formatter or linter beyond `tsc` is introduced yet; adding one is a dependency and needs the doc 19 process.
- **Pre-commit hooks:** none installed. They are bypassable and their absence would hide drift, so CI remains the control; a local `npm run verify` is recommended before pushing.
- **Local safety.** No production credentials, hosts or tokens exist or are needed. The test suites bind to `127.0.0.1` on random ports and delete their data. `.env.local` is gitignored; `.env.example` lists names only. The workstation PostgreSQL service must listen on loopback only (Phase 3 doc 45).
- **Environment validation.** `python tools/ci/check_workflows.py` and `npm ci --ignore-scripts` fail visibly on a wrong checkout or lockfile mismatch. A dedicated `doctor` script is not added: nothing it would check is outside what the suites already check.
