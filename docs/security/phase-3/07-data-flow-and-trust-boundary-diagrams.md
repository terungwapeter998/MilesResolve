# Data Flow and Trust Boundary Diagrams

| Field | Value |
|---|---|
| Document ID | P3-D07 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

Diagrams are unrendered Mermaid text.

## Platform data flows

```mermaid
flowchart LR
  U[Tenant user] -->|TB-01| API
  X[Business system] -->|TB-02 webhooks| API
  API -->|TB-03| DB[(PostgreSQL with RLS)]
  W[Worker] -->|TB-03| DB
  D[Dispatcher] -->|TB-12| DB
  W -->|TB-07| X
  W -->|TB-04| M[Model provider]
  M -->|TB-05 untrusted| W
  K[Knowledge documents] -->|TB-06 untrusted| W
  S[Platform staff] -->|TB-08| API
  CI[Pipeline] -->|TB-10| API
  I[Infrastructure admin] -.overrides.-> DB
```

## Tenant context propagation

```mermaid
flowchart TB
  subgraph TenantA[Tenant A context]
    a1[Session A] --> a2[Request context A] --> a3[Transaction: SET LOCAL A]
  end
  subgraph Shared[Shared processes and stores]
    a3 --> pg[(Rows tagged A and B, forced RLS)]
    a2 --> job[Job envelope A] --> wk[Worker sets A per task] --> pg
    a2 --> cache[Cache key prefixed A]
    a2 --> obj[Object key prefixed A, signed link]
    wk --> idx[Retrieval filtered to A before ranking] --> ctx[Model context A only]
  end
```

**Not yet in the design:** a separate queue product, workflow engine product, cache server or object store has been selected (ADR-005 engine deferred, ADR-014 proposed). The boundaries above apply to whichever is chosen.
