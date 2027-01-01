# Phase 23: tenant configuration security

| Control | Enforced by |
|---|---|
| Tenant isolation | forced row security on three tables |
| Read | `config.read` in row policy |
| Write | `config.author`, `config.publish` (second factor) in triggers |
| Immutability | guards and column grants |
| No tenant code | closed node registry, unknown fields refused |
| Secrets | no secret field exists; nothing resolves a secret name from content |
| Export | own tenant only |
| Quotas | 500 definitions, 500 versions, 64 KiB, 40 nodes |

Gaps: no rate limit specific to these routes; a tenant could type a secret into a title and nothing detects it.
