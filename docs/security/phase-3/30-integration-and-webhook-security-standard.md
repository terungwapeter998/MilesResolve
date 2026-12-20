# Integration and Webhook Security Standard

| Field | Value |
|---|---|
| Document ID | P3-D30 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

| Area | Requirement |
|---|---|
| Connection ownership | One provider account connection belongs to one tenant; OAuth state bound to tenant and session |
| Scopes | Least needed; read and write credentials separate |
| Storage | Secret store; reference in database; never logged |
| Callback | Exact redirect URIs; state and PKCE where supported |
| Signature | Verify raw body with constant-time comparison before parsing |
| Freshness and identity | Timestamp window where provided; store event ID |
| Tenant binding | From the connection that verified the signature, never from a payload field |
| Processing | Schema validation, idempotent, retry safe, dead-letter with alert |
| Rotation and revocation | Overlapping secrets; revoke at provider on offboarding |
| Outbound | Timeouts, bounded retries with idempotency key, unknown outcome verified |
| Logs | Metadata only |

**Provider signature, idempotency and read-back capabilities are unverified** (needs the Phase 2 spike). A compromised tenant connection must reach only that tenant.
