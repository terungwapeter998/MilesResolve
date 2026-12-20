# Platform Operator Access Governance

| Field | Value |
|---|---|
| Document ID | P3-D21 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

Operating a platform gives no right to customer content.

## Privilege separation

Infrastructure, provisioning, billing, security operations, support and incident response are distinct permissions. Today one person holds all: **separation is not in effect** (P2-RISK-03, accepted until pilot).

## Exceptional access (MRS-SEC-020)

Justification with ticket, second-person approval, named tenant and scope, at most 8 hours, read-only unless stated, every access recorded, revocable, visible to the tenant, reviewed afterwards.

## Break-glass

For platform failure only. Separate hardware-key-protected identity, alert on use, automatic expiry, mandatory review within 2 working days. With one person there is no second approver: break-glass use must then be recorded outside the system it affects.
