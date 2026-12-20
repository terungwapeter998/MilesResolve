# Cache, Storage and AI Isolation Assessment

| Field | Value |
|---|---|
| Document ID | P5-D07 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

**Nothing exists:** no cache, session store, object storage, upload or download, search index, vector store, embedding pipeline, model gateway, prompt construction, retrieval, agent memory, tool execution, connector or webhook handler. The relevant technology decisions are unmade: ADR-006 vector retrieval PROPOSED, ADR-014 secrets and object storage PROPOSED, ADR-010 identity DEFERRED to Phase 6.

Approved constraints that apply (ADR-022, ADR-023): the model is an untrusted component; it never decides authorization; retrieval authorization happens before content enters model context. Phase 3 documents specify the security requirements.

| Area | Assessable now | Phase 5 deliverable |
|---|---|---|
| Cache keys | No | Rule: every cached tenant-owned value is keyed by tenant and invalidated on membership, permission and lifecycle change (doc 30) |
| Object storage | No | Rule: ownership lives in a database row checked by the backend; a path is never authorization; signed URLs are generated only after the ownership check (doc 31) |
| Retrieval and AI context | No | Rule: tenant scope is applied by a trusted boundary, not by a model-generated filter; tests required before ADR-006 closes (doc 32) |
| Webhooks and integrations | No | Rule: tenant mapped from the authenticated integration identity and registered connection, never from the payload (doc 33) |

Each row is **designed or proposed only**. Isolation tests for these paths cannot be written until a component exists to test; the plan is to write the tests as the isolation test kit (Program II WP5.3) that every module must pass before it can merge.
