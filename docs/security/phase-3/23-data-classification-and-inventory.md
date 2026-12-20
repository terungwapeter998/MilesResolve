# Data Classification and Inventory

| Field | Value |
|---|---|
| Document ID | P3-D23 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

No real data is processed. **Sensitive** and **personal** are separate marks from the class.

## Classes

| Class | Processing and access | Encryption | Retention | Logging | Export | Deletion | Third parties |
|---|---|---|---|---|---|---|---|
| Public | Any | In transit | As published | Allowed | Free | On withdrawal | Allowed |
| Internal | Staff and services | In transit and at rest | Business need | No secrets | Controlled | Scheduled | Under contract |
| Confidential | Need to know within tenant | In transit and at rest | Approved period | Identifiers only | Permission and record | Scheduled, derived data included | Approved processors |
| Restricted | Named purpose only | Adds field or per-subject encryption | Shortest possible | Never | Exceptional, recorded | Prompt, key destruction where used | Only if unavoidable and contracted |

## Inventory

"P" personal, "S" sensitive.

| Category | Class | Marks | Subjects |
|---|---|---|---|
| Tenant identity | Internal | - | Organizations |
| User identity | Confidential | P | Tenant staff |
| Customer identity and contact | Confidential | P | Customers |
| Conversations and tickets | Confidential | P, possibly S | Customers |
| Attachments | Restricted until inspected | P, S | Customers |
| Transaction and order references | Confidential | P | Customers |
| Payment-related metadata | Restricted | P, S | Customers |
| Knowledge content | Confidential | possibly P | Varies |
| AI prompts and responses | Confidential | P | Customers |
| Embeddings | Confidential, as source | P | Customers |
| Workflow records and execution evidence | Confidential | pseudonymous P | All |
| Audit events and security telemetry | Confidential | pseudonymous P | Users |
| Usage records | Internal | - | Organizations |
| Credentials and keys | Restricted | S | Platform and tenants |

Card numbers must never be stored or received; use provider references.
