# Threat model

Written 2026-12-22 by the implementing agent. Not independently reviewed.

| Threat | Control | Evidence | Remaining |
|---|---|---|---|
| Injection in a message | Untrusted text only in the user turn; strict schema; no tools; no execution; rule-based risk; new links rejected | unit tests; datasets | Not measured against any model |
| Model treated as authority | Proposal only; decided once by a person; high risk needs an administrator | database tests | A reviewer may approve carelessly |
| Forged "model output" | Only the system role may write proposals, attempts and task results | database tests | Code running in the application can act as the system |
| Cross-tenant access | Forced row security on every tenant table; per-tenant content login | database tests | Maintenance sees which tenants have queued work |
| Provider key theft | Files, not database; worker only; never logged; fixed hosts; no redirects | unit tests for key format and error text; hosts and redirects by code | Host compromise |
| Cost exhaustion | Off by default; per-request and monthly budget under a lock; concurrency limit | database tests | Concurrency limit and simultaneous spend not tested |
| Audit tampering | Append-only, chained per tenant; written only from triggers | database tests | A superuser can rewrite the whole chain; no external anchor |
| Replay or duplicate work | One task per message and kind; no business operation to repeat | by constraint; not tested | A retried request may be billed twice |
| Operator misuse | Live second-factor session; every registry write recorded | database tests | One operator can evaluate and approve |
| Dependency compromise | No new dependency | package.json | |
