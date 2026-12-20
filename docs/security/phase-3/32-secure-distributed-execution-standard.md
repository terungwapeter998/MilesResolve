# Secure Distributed Execution Standard

| Field | Value |
|---|---|
| Document ID | P3-D32 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

Applies ADR-004, ADR-005, ADR-024 and deliverable 12.

1. Every job, event and workflow carries tenant, initiating actor, authorization record, policy version, correlation ID.
2. The envelope is written by the producer in the same transaction; consumers verify referenced records.
3. Before any consequential effect, revalidate: tenant state, actor and approver still permitted, approval unexpired, values unchanged, policy version, emergency stop.
4. Commit `dispatching` before calling the provider. A timeout is unknown, never failed or succeeded.
5. One open intent per resource and action; idempotency key per intent.
6. Retries, recovery, compensation and reconciliation obey rules 1 to 5.
7. Poison messages are parked, not dropped.

**Verified now:** only the single-open-intent constraint and the dispatcher grants, on the reference schema. Everything else is **NOT VERIFIED**.
