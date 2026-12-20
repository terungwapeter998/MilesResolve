# Artifact Registry Governance

| Field | Value |
|---|---|
| Document ID | P4-D23 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

**No registry is in use and none is selected.** The only artifact is a local package tarball. This standard says what any registry must satisfy before a first artifact is stored or deployed.

- **Identity:** deploy by digest (`sha256:…` or manifest digest), never by a mutable tag or "latest". The release manifest carries the digest and the deployment checks it.
- **Immutability:** release tags and published versions cannot be overwritten or deleted by ordinary developers; deletion needs the owner and a recorded reason.
- **Access:** pull by the deployment identity only; push only by the release workflow; no shared long-lived credentials; no personal tokens in CI.
- **Retention:** keep every released artifact, its SBOM, attestation and manifest for as long as the release may be redeployed or investigated; the period is an owner decision (not set).
- **Audit:** registry access logging on; reviewed during incidents.
- **Candidates (not decided):** GitHub Packages or a container registry from the provider chosen under ADR-008. Neither is approved.
- **Availability:** if the registry is down the release is delayed, not bypassed.
