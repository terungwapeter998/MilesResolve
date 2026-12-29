# Data Retention, Export and Deletion Controls

| Field | Value |
|---|---|
| Document ID | P3-D25 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

**Owner-set engineering defaults (46 D-4, 2026-12-20):** audit and security logs 1 year hot then 7 years archived; financial, transaction and dispute records 7 years; user and operational personal data 30-day soft-delete then purge, excluding legally required records; all tenant-configurable. Legal review of these periods is pending and none is implemented. **No real personal data may be collected** until the owner lifts that rule (SR-06).

| Store | Deletion mechanism | Honest limit |
|---|---|---|
| Primary rows | Scheduled delete job under tenant context | Legal hold suspends |
| Attachments and objects | Delete with record | Versioned stores keep old versions until expiry |
| Caches | Expiry and invalidation | Short delay |
| Embeddings and search indexes | Delete with source | Must be tested |
| Exports | Short expiry, then delete | Downloaded copies are outside control |
| Evidence ledger | No direct personal data; destroy per-subject key (ADR-009) | Keyed hashes remain; legal acceptance unconfirmed |
| Replicas | Follow primary | Lag |
| Backups | Age out on schedule; reapply deletions after restore | **Not immediate** |
| Model provider | Per contract | Unknown until a provider is chosen |
| Logs | Allow-listed, short retention | Past mistakes need purge |

Export: permissioned, tenant context, recorded, expiring signed link. Deletion completion is recorded per store. **NOT VERIFIED:** nothing implements this.
