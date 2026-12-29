# Artifact Signing and Verification Standard

| Field | Value |
|---|---|
| Document ID | P4-D22 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

**Implementation status: NOT IMPLEMENTED.** `signatures.status` is `none`; production manifests need `signed`.

## Options evaluated

| Option | Strength | Cost and risk |
|---|---|---|
| Keyless signing tied to the GitHub workflow identity (Sigstore) | No long-lived key to steal; signature bound to repository and workflow | Depends on public transparency and identity services; offline verification needs bundles |
| Signing key held in the managed secret store or KMS (ADR-014, not chosen) | Under owner control; offline verification | Key custody, rotation and revocation to run |
| Local key on a workstation | Simple | Single point of compromise; not acceptable for production |

**Proposed:** keyless attestation (doc 21) first, because it adds no secret to protect; revisit if offline verification or a customer requires a managed key. This is a proposal for owner decision (ADR-P4-02).

## Trust policy

Identity to trust: the release workflow of `terungwapeter998/milesresolve` on tags `v*`. Anything else is rejected. Verification occurs at deployment and on any artifact fetched for use. If the verifier, the identity service or the signature is unavailable, the deployment stops (fail closed); there is no override flag.

## Key rotation and revocation

Keyless: no key; revocation is by disabling the workflow, restricting tags, and refusing signatures issued after an incident time. Managed key: rotate on schedule and on exposure, with overlap for verification, mirroring the ADR-030 key states.

A signature shows who built the artifact, not that it is safe; the SBOM, scans and tests carry that burden.
