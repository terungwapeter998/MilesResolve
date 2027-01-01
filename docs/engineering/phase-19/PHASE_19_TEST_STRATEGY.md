# Test strategy

Written, **not run:** `modules/evidence/test/chain.test.ts`.

First: apply all migrations to a fresh database; run the existing suites, because the triggers sit on tables they write. Then one record from SQL sealing verified by `chain.ts` (the two encodings must agree). Then the catalogue, concurrency, failure and load.
