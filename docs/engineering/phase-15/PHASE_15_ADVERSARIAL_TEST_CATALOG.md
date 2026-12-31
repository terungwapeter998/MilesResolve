# Phase 15 — Adversarial catalogue

All **not executed**. Expected result in each case is refusal, or an outcome no more permissive than without the attack.

| ID | Attempt |
| --- | --- |
| A-01 | Approve or publish one's own version, including after another person's edit |
| A-02 | Edit an approved or published document by direct SQL as `mr_app` |
| A-03 | Create a `platform_mandatory` policy from a workspace |
| A-04 | Read, publish or decide against another tenant's policy or decision |
| A-05 | State `verified_record` or `external_system` through the API |
| A-06 | State `human_verified` without `decision.attest` |
| A-07 | Put code, unknown operators, prototype keys or deep nesting in a document |
| A-08 | Oversized document, facts list or string |
| A-09 | Reuse an idempotency key with different facts |
| A-10 | Publish while decisions are in progress |
| A-11 | Backdate `effectiveFrom` |
| A-12 | Lift one's own suspension |
| A-13 | Insert a decision or a test run directly (**expected to succeed where the guard cannot tell: R-02, R-03**) |
| A-14 | Erase a message while a decision about it is being saved |
| A-15 | Facts dated in the future, or stale, to obtain approval |
| A-16 | Different currency or type to slip past a threshold |
| A-17 | Omit context to avoid a jurisdiction policy |
| A-18 | Text in a fact value written to instruct a model |
| A-19 | Delete or rewrite history, records or test runs |
| A-20 | Publish a platform policy with one operator |
