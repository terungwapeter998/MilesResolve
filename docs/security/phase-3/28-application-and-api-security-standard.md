# Application and API Security Standard

| Field | Value |
|---|---|
| Document ID | P3-D28 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

| Area | Requirement | Test |
|---|---|---|
| Authentication and tenant binding | Every non-public route; tenant from session | Anonymous and cross-tenant matrix |
| Authorization | Function and object level, deny by default | Generated route matrix |
| Input | Schema validation, reject unknown fields (mass assignment) | Fuzz, extra fields |
| Injection | Parameterized queries only | Static rule, injection tests |
| Output | Explicit response schemas, encoding | Excess field test |
| XSS and CSP | Escape by default; strict Content Security Policy | Stored payload test |
| CSRF | SameSite plus token on state change | Missing token |
| CORS and headers | Explicit origins; HSTS, nosniff, frame denial | Header test |
| SSRF and redirects | Allow-listed egress and redirect targets | Metadata address test |
| Paths and uploads | Server-chosen names, type and size limits, inspect before use | Traversal and oversize |
| Deserialization | Data formats only | Review |
| Races | Constraints and row locks on money paths | Concurrent requests |
| Limits | Size, pagination, rate, per tenant | Bypass tests |
| Idempotency and replay | Keys on consequential requests | Repeat request |
| Versioning | Per ADR-011 | Contract tests |
| Errors | No internals; correlation ID | Error review |
| Smuggling | One HTTP parser chain; review at deployment | Deployment test |

Frontend controls are never authorization. **No application exists.**
