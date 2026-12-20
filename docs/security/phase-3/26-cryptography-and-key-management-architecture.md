# Cryptography and Key Management Architecture

| Field | Value |
|---|---|
| Document ID | P3-D26 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

Provider-neutral. Managed KMS or HSM is an option, not a selection (GAP-08). Use maintained libraries; no custom algorithms.

| Use | Requirement |
|---|---|
| In transit | TLS 1.2 or later, certificate verification everywhere including database |
| Database, objects, backups at rest | Platform encryption; backups with a separate key |
| Field or per-subject | Restricted fields and per-subject keys (ADR-009), authenticated encryption |
| Passwords | Argon2id, only if not delegated |
| Tokens | Store hashes of refresh and API tokens |
| Signing | Asymmetric for service assertions; HMAC for webhook verification as providers require |
| Ledger | Hash chain with head anchored outside the database |
| Environments | Separate keys, none shared |

## Keys

| Key | Owner | Store | Rotation | Revocation | Recovery |
|---|---|---|---|---|---|
| Root | Project Owner | KMS or HSM | Provider policy | Disable | Two-person custody before pilot |
| Data encryption | Platform | Wrapped by root | Yearly or on incident | Re-encrypt | From wrapped copy |
| Per-subject | Platform per tenant | Wrapped, separate table | None | Destroy to erase | **Deliberately none** |
| Backup | Infrastructure | Separate from data | Yearly | Retain until backups expire | Escrowed |
| Webhook and OAuth | Tenant connection | Secret store | Provider driven | Revoke at provider | Reissue |

Key use is logged. Tenant-specific keys only where contract requires. Key destruction must also reach key backups or erasure is incomplete.
