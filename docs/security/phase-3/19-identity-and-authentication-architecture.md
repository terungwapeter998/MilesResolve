# Identity and Authentication Architecture

| Field | Value |
|---|---|
| Document ID | P3-D19 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

No identity provider is selected. Design is provider-neutral with OIDC and enterprise federation compatibility. **All PROPOSED.**

| Subject | Requirement |
|---|---|
| Credentials | Prefer a managed OIDC provider over storing passwords; if passwords: memory-hard hash (Argon2id), breached-password check |
| MFA | Required for privileged and approving users (MRS-SEC-012); phishing-resistant for platform operators |
| Sessions | Server-side, HttpOnly, Secure, SameSite cookie; new ID at sign-in (fixation); idle and absolute expiry |
| Tokens | Short-lived; refresh rotation with reuse detection |
| Revocation | On sign-out, password or MFA change, role removal, suspension; effective on next request |
| Recovery | No weaker than sign-in; single-use expiring link; notify user |
| Abuse | Per-account and per-source limits; credential-stuffing and unusual sign-in alerts |
| Devices | User can list and end sessions |
| WebSocket and workers | Same identity rules; reauthorize on state change |
| Service boundaries | Identity is never taken from an unauthenticated header |

User enumeration: identical responses for unknown and known accounts.
