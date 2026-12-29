# Software Supply-Chain Risk Assessment

| Field | Value |
|---|---|
| Document ID | P4-D07 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Inventory (2026-12-20)

| Component | Where | Pin | Integrity |
|---|---|---|---|
| `typescript` 6.0.3, `@types/node` 24.19.5, `undici-types` 7.24.6 (transitive) | `package-lock.json` | exact | sha512 in lockfile; `npm audit`: 0 vulnerabilities |
| `actions/checkout` v4.2.2 | workflow | `11bd7190…`, matches the tag on the upstream repository when checked | commit SHA |
| `actions/setup-node` v6.5.0 | workflow | `24997072…` taken from `git ls-remote` | commit SHA, not independently audited |
| `actions/upload-artifact` v7.0.2 | workflow | `cf430e03…` same method | commit SHA, not independently audited |
| Node 24.19.0 binary | downloaded by `setup-node` at run time | version exact | not checksum-verified by this repository |
| Runner image `ubuntu-24.04`, Python, PostgreSQL | hosted by GitHub | floating | version recorded per run only |
| Third-party packages shipped in the artifact | none | n/a | the package has zero runtime dependencies |

## Risks and treatment

| Risk | Present? | Treatment |
|---|---|---|
| Dependency confusion or typosquatting | Low: 3 packages, exact names, scoped `@types/node`, no private registry | Lockfile diff review; policy doc 19 |
| Malicious install script | Prevented: `ignore-scripts=true` in `.npmrc` and `--ignore-scripts` in CI | Tested by a clean install |
| Compromised action tag | Mitigated by SHA pins; linter WF-01 blocks tags | Residual: pinned SHA could itself be malicious; no allow-list of publishers |
| Mutable runner and downloaded Node | Open | Version printed; could pin by checksum later |
| Registry or action compromise | Not preventable here | Detect via lockfile integrity and `npm audit`; incident response in Phase 3 doc 34 |
| Unverified binaries or code generators | None used | n/a |
| Dependency update automation | None configured | Manual updates under doc 19 until configured |

No SBOM, provenance or signature protects a consumer yet because there is no consumer or release (docs 20 to 22).
