# Engineering Platform Constitution

| Field | Value |
|---|---|
| Document ID | P4-D10 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

The 15 laws, each with its enforcement point, current state and who can waive it. "Verified" means a test or run shows the control works; it does not mean GitHub enforces it.

| Law | Enforced by | State | Waiver |
|---|---|---|---|
| 1 Source authority | Protected `main`; release manifest `source.commit` and `source.tag` | Manifest field validated; protection absent | Owner, doc 39 |
| 2 Review authority | PR template, CODEOWNERS, required reviews | Template and owners present; review rule off until a second person exists | Owner |
| 3 Reproducible delivery | Lockfile, pinned Node, `check_pack_reproducible.py` | Package reproducible on one machine (43) | Owner |
| 4 Dependency accountability | Lockfile, `.npmrc`, doc 19, SBOM | 3 packages recorded; update policy written | Owner |
| 5 Test evidence | `evidence.json` per run, test counts in 43 | Implemented, not yet run on GitHub | none |
| 6 Security enforcement | Secret scan, isolation suites, signed-context suite in CI | In CI config; first-run result pending | none |
| 7 Architecture enforcement | `check-deps.mjs` (FF-01, 02, 06; 03/04 mechanism) | Verified on fixtures; no modules to check | Owner, expiring |
| 8 Artifact integrity | SHA-256, SBOM, manifest validator | Digest and SBOM real; signature and provenance not implemented | Owner |
| 9 Deployment authority | Manifest `target: production` needs attestation, signature, tests, approvals | Validator refuses; no deployment path exists, none may be created | Owner plus second approver |
| 10 Configuration integrity | doc 28 and startup validation (to be built with the application) | Standard only | Owner |
| 11 Database evolution safety | `check_migrations.py`, suites on real PostgreSQL | Verified on migration 001 | Owner |
| 12 Recoverable change | `recovery:` header per migration; doc 34 | Declared per migration; no rollback tested because nothing is deployed | Owner |
| 13 Evidence preservation | Artifact retention 90 days; docs in git | Short-lived log retention; git is the durable record | Owner |
| 14 No silent bypass | Linter has no ignore syntax; exceptions are dated documents (doc 39) | Enforced in tooling; GitHub admin bypass depends on protection settings | Owner |
| 15 Continuous enforcement | CI `verify` job | Pending first run | none |

Conflicts with predecessor text: none found. ADR-029 ("each rule seen to fail once") is met for the rules built: 5 fixture and mutation failures for the architecture checker and 4 for the workflow linter are recorded in 43.
