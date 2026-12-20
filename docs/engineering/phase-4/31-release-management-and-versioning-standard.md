# Release Management and Versioning Standard

| Field | Value |
|---|---|
| Document ID | P4-D31 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Identity

Version `MAJOR.MINOR.PATCH` (semantic) for the package and for releases; the tag is `v<version>` on a commit of `main`, annotated, created by the owner or the release workflow only, never moved. The manifest enforces the match (RM-03). Only fields that can be filled truthfully exist in the manifest schema (`tools/release/validate_manifest.py`): release id, version, classification, target; source repository, commit (40 hex), tag; artifacts with SHA-256 and size; SBOM format, file and digest; provenance and signature status plus reference; CI run URL and test result; approvals; migrations; optional approval exception.

## Classification and approval

| Class | Approvals required (RM-06) |
|---|---|
| standard, patch, infrastructure-only | 1 distinct approver |
| security, hotfix, emergency, database-only | 2 distinct approvers, or an `approvalException` with reference and expiry (doc 39) |

With one trusted person this means every non-standard release needs a recorded exception until the second administrator exists (SEC-F06). The exception names its reference; it does not make the release look approved by two people. A person cannot be counted twice (distinct `actor`). **An approval counts only for the commit recorded in it** (`approvals[].commit` must equal `source.commit`): a new commit needs new approvals, so a stale approval cannot carry over. An `approvalException` needs a reference and an expiry date that has not passed (today's date is used; a past or unparseable date is invalid).

## Gates by target

Staging: valid manifest and matching file digests. Production additionally: provenance `attested`, signature `signed`, `testsPassed: true`, an `https` CI run reference (RM-07). Today a production manifest cannot be valid because neither provenance nor signing is implemented, and **no production release can be made**; this is the intended state.

## Candidate

`evidence/candidate-release-manifest-0.1.0.json` is a real candidate for the real package, built from commit `0aaffd2d…`: digests match the files, and the validator **refuses it** (RM-06: zero approvals). It is not approved and no tag `v0.1.0` exists. It demonstrates the gate; it is not a release.

## Release record

Release evidence is kept with the manifest: tag, commit, digest, SBOM reference, attestation reference, CI run, approvals, deployments. Immutable once published; corrections are a new release.
