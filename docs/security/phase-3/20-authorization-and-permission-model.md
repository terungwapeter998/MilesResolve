# Authorization and Permission Model

| Field | Value |
|---|---|
| Document ID | P3-D20 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

## Model

**Roles grant permissions; resource and attribute checks narrow them.** RBAC alone cannot express limits or self-approval; a full policy language is not justified yet. Consequential actions additionally pass the deterministic decision engine.

| Role | Scope | May | Never |
|---|---|---|---|
| Tenant administrator | One tenant | Manage users, connections, policies | Approve own requests; platform actions |
| Supervisor | One tenant | Approve within limits | Approve own |
| Agent | One tenant | Handle cases, request actions | Change policy |
| Auditor | One tenant | Read evidence | Change anything |
| Platform provisioning | Platform | Create, suspend tenants | Read business data |
| Platform billing | Platform | Entitlements and usage | Read business data |
| Platform security | Platform | Security events, incidents | Read content without grant |
| Platform support | Platform | Diagnostics without content | Read content without grant; approve tenant actions |
| Service: API, worker, dispatcher, verifier | Workload | Their listed operations | Use each other's credentials |

## Rules

Deny by default, also when the authorization service fails. Object-level check on every resource. Permissions are re-read, not cached beyond a short bound, and rechecked at dispatch (MRS-DEC-006). No user grants a role above their own. Temporary and delegated authority carries an expiry. Separation of duties per MRS-DEC-009. Role names are proposals; keep the set small.
