# Execution ledger

Captured for an action: request (with argument and destination digests), rule checks, approvals, each dispatch and answer, each state change, provider reports, callbacks, attestations, plus linked workflow, authorization and policy records.

No execution state is decided here. A conflict between Phase 18's state and later reports keeps both and opens a `contradicted_outcome` case.

Readiness, adapter version and provider account are not separate records. Compensation is visible as the undo run (`compensates`) and its actions.
