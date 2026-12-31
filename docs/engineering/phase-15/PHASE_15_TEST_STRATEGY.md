# Phase 15 — Test strategy

The owner designs the tests. No test suite was written and nothing was run. Suggested order, by risk:

1. **It builds:** type check, unit and architecture tests, migration linter, apply all migrations to a fresh database.
2. **Message erasure still works** as `mr_platform` and `mr_maintenance`: a new trigger runs on every erasure.
3. **Lifecycle:** every allowed and refused transition; separation of duties; publish, schedule, supersede, retire.
4. **Isolation:** two tenants against every table and route.
5. **Engine:** run the corpus; boundary days across time zones and daylight saving; properties such as "removing a fact
   never makes an outcome more permissive" and "adding a policy never makes it more permissive"; mutation testing.
6. **Idempotency and concurrency:** same key in parallel; publication during evaluation.
7. **API:** each route, body limits, error codes.
8. **Evaluation run** of `seed-policy.dataset.json` and `seed-policy-combined.dataset.json`.
9. **Retention and customer erasure:** nothing removed before the period or under a hold; merged customers included.
10. **Console screens** in a browser.

Test expectations must be written from business requirements, not copied from engine output, and a model's judgement must
never be the only oracle.
