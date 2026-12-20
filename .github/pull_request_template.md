## Change
What changes and why. Link the requirement, finding or ADR (for example SEC-F07, ADR-030, E-F03).

## Classification
- [ ] Standard  - [ ] Security-sensitive  - [ ] Tenant identity, ownership, policy or cache  - [ ] Migration  - [ ] Dependency  - [ ] Workflow or tooling

Tenant-isolation changes (identity, ownership, database policy, cache keys, retrieval, authorization) are high impact: the isolation suites must run and be green.

## Impact
- Domains affected:
- Security impact:
- Data impact:
- API or event compatibility:
- Migration (compatible with the previous application version? recovery plan):

## Evidence
Paste commands and results. A passing suite is not a security claim beyond what it tests.
- [ ] `npm run verify`
- [ ] `python security/tests/rls/run_rls_tests.py`
- [ ] `python security/tests/rls/run_signed_context_tests.py`
- [ ] `python security/tools/scan_secrets.py --worktree`

## Rollback or recovery
How this is undone, or why it cannot be (and the forward-recovery plan).
