# Build Provenance and Attestation Standard

| Field | Value |
|---|---|
| Document ID | P4-D21 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

**Implementation status: NOT IMPLEMENTED. No provenance exists today and none is claimed.** The manifest field `provenance.status` is `none`, and the validator refuses a production manifest unless it is `attested` with a reference.

## Design

Provenance connects source repository, commit, workflow, builder identity, build inputs, output artifact and its digest. On GitHub-hosted runners the matching mechanism is a build attestation created in the release workflow from the workflow's OIDC identity (the GitHub `actions/attest-build-provenance` action, SHA-pinned like any action), stored with the artifact and verified before deployment with `gh attestation verify <file> --repo terungwapeter998/milesresolve`. Requirements for adopting it:

1. A separate release workflow on protected refs (tags matching `v*`), with only the permissions the attestation needs (`id-token: write`, `attestations: write`, `contents: read`), never triggered by pull requests; linter rules for these permissions must be added first.
2. The attested subject is the exact tarball whose SHA-256 appears in the manifest.
3. The deploy side verifies the attestation, the repository and workflow identity, and the digest, and fails closed.
4. Build inputs recorded: commit, lockfile digest, Node and npm versions (already available in `evidence.json`).

## SLSA

No SLSA level is claimed. Reaching an applicable level requires a hardened, isolated, non-forgeable build service and verified provenance; none is demonstrated. Hosted runners do not by themselves satisfy that, and the evidence has not been verified.

## Verification when implemented

Tamper tests: change one byte of the artifact (verification must fail); verify against another repository or workflow identity (must fail); verify without the attestation (must fail). Not run: nothing exists to run them against.
