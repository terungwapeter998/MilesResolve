# Phase 26: decision records

**ADR-26-01 Extend existing controls.** Retention, erasure, holds and admission already have owners. Governance adds
conditions to them. Cost: rules live in several places.

**ADR-26-02 Enforce in triggers.** Cost: a trigger over another module's table is less visible than application code.

**ADR-26-03 Generic versioned registers.** Eight registers share one table, with required fields checked in code. Cost:
references between entries (activity to purpose, obligation to control) are not checked by the database.

**ADR-26-04 No legal periods built in.** Due dates, notification dates and retention periods are entered by a person with
their basis. Cost: nothing warns if a person enters the wrong one.

**ADR-26-05 "Verified" and "attested" are different.** Verified means the platform looked. Everything else is a person's
statement.

**ADR-26-06 A hold takes effect at once; releasing it takes two people.** Preserving is the safe direction.

**ADR-26-07 Enforcement is off until a workspace turns it on.** Turning it on with no supplier records would stop every
model call.

**ADR-26-08 Restore reconciliation by journal replay.** The journal lives outside the database being restored. Cost: it must
be exported and kept; replay does not cover restrictions or access changes.

**ADR-26-09 Governance is written to the Phase 19 ledger** by the same capture triggers other modules use. Free text is
recorded as a digest only. The governance tables stay the working record.

**ADR-26-10 Erasure requests to other systems are Phase 18 actions** (`privacy.erasure_request`), so approval, signing,
retries and outcomes are the gateway's. Cost: one receiving endpoint per workspace, which must pass requests on by
`targetSystem`; the operation type stays disabled until an operator enables it.
