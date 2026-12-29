# ADR-P4-02: Software Delivery Baseline

| Field | Value |
|---|---|
| Document ID | P4-A02 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Status

PROPOSED. Not approved. Only the Project Owner can approve. Each decision below stays reversible until an artifact depends on it.

## Context

The repository holds documentation, a small TypeScript library, SQL, and verification tools. There is no deployable artifact, target environment, or second engineer. Phase 2 approved ADR-001 (modular monolith), ADR-017 (one image, several roles) and ADR-027 (single region). ADR-008, 014 and 015 are not approved.

## Decisions proposed

| # | Decision | Reason | Reversal cost |
|---|---|---|---|
| 1 | Trunk-based development: protected `main`, short-lived branches, pull requests, squash or rebase merges | One developer, tests run in under a minute, no release trains | Low |
| 2 | GitHub is the source host and runs verification. **This is not approval of GitHub Actions as a deployment platform** | Already in use; nothing deploys | Low |
| 3 | SBOM format CycloneDX, generated with `npm sbom` in the artifact's directory | Native to the toolchain | Low |
| 4 | The only artifact for now is the `npm pack` tarball of `libs/tenant-context`, identified by SHA-256 | It is the only thing that exists | Low |
| 5 | No SLSA level is claimed; provenance by GitHub build attestation and keyless signing is the proposed first design, implemented only when a release workflow exists | Avoid adding a secret to protect; honest about maturity | Medium |
| 6 | Approvals are bound to a commit; exceptions expire (30 days default, 90 maximum) | Closes SR-E and SR-F | Low |
| 7 | Every gate tool fails closed and has no ignore syntax; skips and `continue-on-error` are violations | SR-A to SR-G | Low |
| 8 | No container, cloud, IaC or registry choice is made here | Belongs to ADR-008 and ADR-015 | n/a |
| 9 | No numeric reliability, coverage or health thresholds until measured | Avoid invented targets | n/a |

## Consequences

The delivery system can be verified locally and extended without rework. It cannot release or deploy, by design: the release validator refuses a production manifest without attestation and signature. Until `main` is protected the controls are advisory.

## Alternatives not chosen

Pre-commit hooks (bypassable, false comfort); release branches (no cadence); self-hosted runners (new attack surface for no benefit now); SPDX (no consumer requires it).
