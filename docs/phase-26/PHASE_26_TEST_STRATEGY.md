# Phase 26: test strategy

Written: `apps/test/governance.test.ts` (inventory coverage, unknown is restricted, register fields, erasure systems).

To write, in this order:
1. Migration applies to a populated database.
2. Replaced functions behave as before with no holds: content purge, customer expiry, retention hold check.
3. Holds: every path that removes data, as `mr_app`, `mr_maintenance` and `mr_platform`.
4. Row security and guard triggers for each table.
5. Disclosure and restriction refusals through the real AI runtime and send worker.
6. Request lifecycle through the console API.
7. Backup, restore and replay.
8. The catalogue's remaining scenarios.

Then the full existing suites, type check, SQL ownership and architecture checks.
