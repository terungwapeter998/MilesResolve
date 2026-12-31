# Test strategy

The owner will design and run the tests. Written so far: `modules/execution/test/verification.test.ts` (parsing, judging, backoff). **Not run.**

Order: `npm run verify`; `verify:py` (migration checker); apply all schema files to a fresh database; existing `action_check.mjs` (sending must still work); then database checks for the new rules, a receiver simulator, the scenario catalogue, failure injection, load.
