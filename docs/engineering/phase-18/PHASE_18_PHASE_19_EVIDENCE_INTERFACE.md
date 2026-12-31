# Evidence interface

Event `operation.state_changed` v1: `operationId, operation, state, attempts, code, evidence, contradicted`; correlation is the workflow run or the action. Published with the change, at least once to each subscriber; consumers deduplicate by event id. No subscriber exists.

Detail stays in Phase 18's records: decisions, approvals, attempts, evidence, verifications, audit entries. `GET /api/operations/<id>/evidence` returns provider evidence. Adapter version is not stored per attempt.

These are operational records, not a ledger. Ledger integration is Phase 19 and is not done.
