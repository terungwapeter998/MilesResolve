# Security

MilesResolve is in development. There is code, but no released version and no running service. It has had no independent security review.

**Reporting a problem:** tell the repository owner privately. Do not put vulnerability details or secrets in an issue, commit or pull request. If a secret is committed, revoke it first; removing it from history is not enough.

**Checks:** `python security/tools/scan_secrets.py --worktree` before committing, `npm run verify`, and the database suites `security/tests/rls/run_*_tests.py` (tenant isolation, identity, events, customer, AI and console). CI (`.github/workflows/security.yml`) runs these.

Security architecture: [docs/security/phase-3/](docs/security/phase-3/). What is built: [README.md](README.md).
