# Reservation and concurrency

AI tasks: `UPDATE usage_counter SET used = used + 1 WHERE … AND used < limit`. The row lock serialises two requests at 999 of 1000; one succeeds.

Lifecycle: reserved → consumed (success) or released (failure); refused; released or refused may become consumed if the task is rerun and succeeds, which can exceed the limit by that amount.

Seats and connectors: advisory lock per workspace and key, then count.

Idempotency: one reservation per (tenant, key, source). Reservations do not expire: a task stuck in queued holds its place until it finishes.

Concurrency tests to write and run: last unit; parallel invites; duplicate task insert; payment notice twice; two workers rolling one period; two approvals of one credit.
