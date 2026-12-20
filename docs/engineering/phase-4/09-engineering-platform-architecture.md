# Engineering Platform Architecture

| Field | Value |
|---|---|
| Document ID | P4-D09 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

The smallest platform that serves the approved architecture: GitHub hosts source and Actions (already in use; this is not an approval of GitHub as a deployment platform); everything else is repository-local scripts with no service to operate. The logical capabilities map to reality as follows.

| # | Capability | Realised by | State |
|---|---|---|---|
| 1 | Source control governance | GitHub, `main` protection (owner action), `.gitattributes` | Host enforcement absent (observed) |
| 2 | Ownership | `.github/CODEOWNERS`, doc 02 | Present; single owner |
| 3 | Developer environment | doc 03 bootstrap, `.editorconfig`, `.npmrc` | Verified on one machine |
| 4 | Pull request governance | PR template, required checks (pending) | Template present |
| 5 | Build | `npm pack` of `libs/tenant-context` (no compile step exists) | Reproducibility experiment passed |
| 6 | Verification | `npm run verify`, Python suites, PostgreSQL suites | Passing locally; GitHub run pending |
| 7 | Security and supply-chain verification | `scan_secrets.py`, `npm audit`, lockfile, workflow linter | Present; scanners are pattern-based |
| 8 | Architecture fitness | `tools/architecture/check-deps.mjs` | Verified on fixtures; zero real modules |
| 9 | Artifact management and provenance | `npm pack`, digests, CycloneDX SBOM, manifest validator | Digests and SBOM real; provenance and signing not implemented |
| 10 | Release management | doc 31, `validate_manifest.py` | Validator real; no release has occurred |
| 11 | Deployment orchestration | none | Not applicable until a target is approved |
| 12 | Environment and configuration | docs 28, 30 | Standards only |
| 13 | Database change management | `check_migrations.py`, doc 25, 26 | Verified on migration 001 |
| 14 | Infrastructure change management | doc 27 | Standard only; no IaC |
| 15 | Operational verification | doc 33, 35 | Standard only |
| 16 | Recovery | doc 34 | Standard only; nothing to roll back yet |
| 17 | Evidence and audit | `record_evidence.py`, workflow artifact | Implemented; not yet run on GitHub |
| 18 | Developer productivity | doc 38, single `npm run verify` | Partial |

Trust transitions (the chain of custody): authorized source (protected branch) → reviewed change (pull request, CODEOWNERS) → verified code (required checks) → controlled build (`npm pack` in CI, planned) → verified artifact (digest, SBOM, manifest validation) → authorized release (approvals in the manifest) → deployment (not defined) → operational verification (doc 33) → evidence (`evidence.json`, run logs). Today the chain is intact only up to "verified artifact, locally".

Not introduced, on purpose: Kubernetes, a service mesh, a separate build platform, a package registry, any cloud provider.
