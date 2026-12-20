# AI Security and Tenant Context Isolation

| Field | Value |
|---|---|
| Document ID | P3-D29 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

## Authority

AI proposes; deterministic authority authorizes; execution performs; verification establishes outcome; evidence records; governance controls. A model cannot assign permissions, override policy, approve, change tenant, hold credentials, run arbitrary code or declare success. Tool calls are validated against registered contracts and authorization.

## Isolation

| Surface | Rule |
|---|---|
| History and memory | Tenant and case scoped; no cross-case memory initially |
| Prompt assembly | Built only from tenant-scoped queries |
| Retrieval, embeddings, vector index | Tenant filter and RLS before ranking; a shared index alone is not isolation |
| Response cache | None across tenants |
| Tool context and agent state | Per case, discarded |
| Evaluation datasets | Synthetic or consented and de-identified |
| Telemetry | No content by default |

## Provider data governance

Minimize and redact before submission; require written terms on retention, training use, location and deletion; record model and prompt versions. **No claim about any provider's retention or training is made: none is selected or contracted.** AI incidents follow 34.
