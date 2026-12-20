# Tenant Lifecycle Security

| Field | Value |
|---|---|
| Document ID | P3-D16 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

States from MRS-TEN-002. **"Restricted" is a flag on active** that blocks outbound effects only, so the approved state set is unchanged.

| State or transition | Sessions and tokens | Jobs and workflows | Webhooks and credentials | In-flight money actions |
|---|---|---|---|---|
| Provisioning | None | None | None | None |
| Active | Valid | Run | Accepted | Normal |
| Restricted | Valid, read only for effects | Effects held | Accepted, stored | Sent ones verified; unsent held |
| Suspended | Revoked; new sign-in refused | Held at dispatch check | Recorded, not acted on; credentials kept unused | Sent ones verified and recorded; never resent |
| Reactivation | New sign-in | Held items reauthorized, not replayed blindly | Resume | Expired approvals need new approval |
| Deprovisioning | Refused | Cancelled after reconciliation | Revoked at provider, then destroyed | Must be resolved before deletion |
| Deleted | None | None | None | Ledger retained per ADR-009 |

Permission and long-lived AI context caches are invalidated on any state change. Export precedes deletion (MRS-TEN-011). Recovery from mistaken deletion is possible only within the backup window and must reapply later deletions. **NOT VERIFIED:** nothing implements this.
