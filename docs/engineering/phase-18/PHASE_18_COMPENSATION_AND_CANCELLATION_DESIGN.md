# Compensation and cancellation

Cancellation works only before anything left (`awaiting_approval`, `approved`) or stops further retries, which leaves `unknown`. `accepted` cannot be cancelled. Cancelling a workflow run does not recall a sent action.

Compensation is Phase 17's: a new run, started by a person, whose actions have their own approvals, keys, verification and history. The original is not rewritten. It is refused while any action of the run is open, `accepted` or `unknown`. Where a step names no compensating operation, the remedy is manual.
