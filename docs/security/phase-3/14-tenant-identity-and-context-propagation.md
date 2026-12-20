# Tenant Identity and Context Propagation

| Field | Value |
|---|---|
| Document ID | P3-D14 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

## Authority

A tenant exists only as a platform record with a state. A user belongs through a stored membership carrying tenant-scoped roles. A session is bound to one membership. **A client-supplied tenant ID is never authority**; at most it selects a resource after the membership is checked.

## Propagation rules

1. The server builds an immutable typed context: tenant, actor, roles, correlation ID.
2. Every transaction starts with `SET LOCAL app.tenant_id`. Session-level `SET` is banned: tested to leak into the next transaction.
3. Policies use `nullif(current_setting('app.tenant_id', true), '')::uuid`; without `nullif` an ended setting reads as an empty string and raises a cast error.
4. Asynchronous work carries tenant in the envelope written by the producer in the same transaction. The consumer verifies referenced records under that tenant.
5. Retries and recovery reload the context from the stored row, never from memory or the payload body.
6. Missing context denies.

## Substitution channels to test (§18.2)

Headers, query, body, path, cookies, token claims, webhook payloads, event payloads, queue messages, workflow arguments, AI tool arguments, cache keys, file paths. None may set tenant. **Test status: NOT VERIFIED** (no server exists).
