# Contract tests: written, not run

`apps/test/developer.test.ts`: key format, secret derivation, signature verification including rotation and replay, backoff, presence of every route in the description.

No test exercises the database, the API process or delivery. Command when testing starts: `node --test apps/test/developer.test.ts`.
