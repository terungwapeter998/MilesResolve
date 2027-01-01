# Automated tests

**Not run. No totals.**

Written: `apps/test/reliability.test.ts` (trace ids, redaction, heartbeats, load summary, experiment definitions, recovery gate).
To run when testing starts: `node --test apps/test/reliability.test.ts`, then typecheck, `tools/ci/check_sql_ownership.py`,
migrations on a throwaway PostgreSQL, and `security/tests/rls`.

Not written: database tests for the new guards (DBI-03..05, DRC-06), and an end-to-end test of the worker under a hold.

Oracle for fault tests: did it commit; did the caller know; was it retried; any duplicate; can it be reconciled; did isolation
hold; does the evidence reconstruct it.
