# Repository forensics

Written 2026-12-22 by the implementing agent. Not independently reviewed.

## Verified in the repository before this work
- No AI code, provider SDK or model call anywhere in `apps/`, `modules/` or `libs/`.
- TypeScript on Node 24, `pg`, no ORM; PostgreSQL with forced row security, signed tenant tokens, permission checks in the database.
- Transactional outbox and per-consumer inbox; a worker process and an ingest process; a console (uncommitted, Phase 9).
- Messages arrive at `app.inbound_receipt`; the application role cannot read their content.
- Rules already written: ADR-022 (AI proposes only), INV-003, INV-015, MRS-AI-001..008, P3-D29 (isolation; no claim about any provider's retention).
- Module rule: `customer` must not depend on `ai-runtime`.

## Not present
No escalation workflow, case module, knowledge base, outbound messaging, refund or order operation, or distributed tracing.

## Assumptions
Provider behaviour is taken from published documentation read on 2026-12-22. No provider has been contacted.
