# Security

MilesResolve is in design. There is no running service and no released code.

**Reporting a problem:** tell the repository owner privately. Do not put vulnerability details or secrets in an issue, commit or pull request. If a secret is committed, revoke it first; removing it from history is not enough.

**Checks:** `python security/tools/scan_secrets.py --worktree` before committing, and `python security/tests/rls/run_rls_tests.py` for the tenant isolation design.

Architecture and status: [docs/security/phase-3/](docs/security/phase-3/).
