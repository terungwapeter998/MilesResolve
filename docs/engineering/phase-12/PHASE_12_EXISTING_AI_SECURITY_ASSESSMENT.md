# Phase 12 existing AI security assessment

Controls that are enforced by the database or the type of the interface, and tested in the ai suite: a person cannot write
attempts, tasks' results or proposals; no caller supplies a prompt, model, endpoint or tenant; AI is off until a tenant
administrator with a second factor turns it on; budget and concurrency checks hold a per-tenant lock; the ledger shows
tampering; erasing a message erases what a model wrote about it.

Controls that are aids only: framing untrusted text; rule-based risk flags.

Weaknesses (details in the repository assessment): F1 duplicate billing on recovery; F2 unbounded response buffering;
F4 budget can be exceeded; F5 no provider-wide disable; F7 direct provider calls not mechanically prevented; F9 incomplete
re-check before sending.

Residual and unmitigated: redaction is pattern-based and does not remove names or free-form identifiers; published passages
are sent unredacted by design; provider retention and training terms are declared by an operator and not verified.

Not yet assessed: network egress restrictions on the host, secret file permissions in deployment.
