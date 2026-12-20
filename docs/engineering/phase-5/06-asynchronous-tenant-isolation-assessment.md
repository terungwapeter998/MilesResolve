# Asynchronous Tenant Isolation Assessment

| Field | Value |
|---|---|
| Document ID | P5-D06 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

**There is no queue, worker, scheduler, event consumer, workflow engine, retry mechanism, dead-letter queue or webhook processor in the repository** (`git ls-files`; nothing under any path). Nothing can be observed, tested or attacked.

What exists that is relevant: the `app.outbox` table with a dispatcher role limited to `(tenant_id, id, claimed)` columns that can set `claimed` but cannot read payload references or business tables (suite cases pass: "dispatcher sees envelopes of all tenants", "cannot read payload references", "cannot read business tables"). This is the only designed asynchronous seam, and its tenant identity comes from the producing transaction's own policy-checked insert (rejection of a foreign tenant id on that table is inferred, not tested; finding T-F09).

Design requirements for later phases (Phase 8 owns messaging) that Phase 5 must hand over as tests and rules, not code: an event envelope carries a tenant id derived from the producing transaction, never from a caller-supplied field; a consumer establishes tenant context from a verified token minted for that unit of work (the 60-second token lifetime means a long-running or retried job must request a new one); before a consequential action the worker re-checks tenant state and membership; poison, retried and dead-letter messages replay under their original tenant only. These are **designed, not implemented, not verified.**
