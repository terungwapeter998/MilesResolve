# Infrastructure and Supply Chain Security

| Field | Value |
|---|---|
| Document ID | P3-D31 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

No cloud provider is assumed. No infrastructure exists.

| Area | Requirement | State |
|---|---|---|
| Network | Only API and webhook intake public; database private; egress allow-list | Proposed |
| Containers | Non-root, read-only filesystem, dropped capabilities, resource limits | Proposed (ADR-015) |
| Images | Minimal base, pinned by digest, scanned, signed with provenance | Proposed |
| Environments | Production separate; no real data elsewhere | Proposed |
| Deployment access | Pipeline only, short-lived identity | Proposed |
| Drift | Infrastructure as code with drift detection | Proposed |
| Dependencies | Lockfiles, update policy, vulnerability scan (MRS-SEC-018) | None exist yet |
| CI actions | Pinned to commit hash; read-only token | Done in security.yml |
| Repository | Protected main, required checks, signed commits, 2FA | UNKNOWN or absent |
| Developer machine | Local services bound to localhost; no production data | SEC-F05 open |

The CI workflow uses runner minutes on a private repository. It has never run.
