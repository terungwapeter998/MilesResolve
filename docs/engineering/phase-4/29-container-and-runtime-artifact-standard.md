# Container and Runtime Artifact Standard

| Field | Value |
|---|---|
| Document ID | P4-D29 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

**No container exists.** Docker is installed locally with the daemon stopped; ADR-015 (containers) is PROPOSED. The following applies when the owner approves it. ADR-017 (one image, several process roles) is approved and sets the central requirement.

- **Base image:** minimal, pinned by digest (`@sha256:…`), source recorded; rebuilt on security updates through the dependency process. Multi-stage build so build tools do not reach the runtime image.
- **Runtime:** non-root user, read-only root filesystem where compatible, no added capabilities, resource limits, explicit ports only, health, readiness and startup endpoints, graceful shutdown on SIGTERM.
- **Secrets:** injected at run time; never baked into layers or build arguments; scan the image and build history.
- **Roles from one image (ADR-017):** API, worker, dispatcher and scheduled jobs use separate credentials. **Required deployment test: the API process cannot load write credentials**; this is not yet testable.
- **Scanning:** image vulnerability and misconfiguration scan (Trivy 0.70.0 is available locally) blocks release above a threshold set by the owner; findings are never silently suppressed.
- **Integrity:** SBOM from the image, signature and attestation (docs 20 to 22), digest-based deployment (doc 23).
- **Retention:** per doc 23. A container is not a security boundary by itself; tenant isolation remains in the database and application.
