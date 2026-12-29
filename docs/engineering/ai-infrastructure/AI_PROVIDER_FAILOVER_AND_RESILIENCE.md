# Failover and resilience

Written 2026-12-22 by the implementing agent. Not independently reviewed.

Timeout per model. Transient failures: retry once after backoff with jitter (or retry-after up to 10 s), then the next eligible model. Five in a row open that provider's breaker for 30 s in that process.
No fallback on authentication, permission, billing, bad request, malformed answer, refusal or invalid output.
A request whose outcome is unknown keeps its worst-case cost against the budget.

| Condition | Result |
|---|---|
| All providers down | task fails `unavailable` or similar; message and all else unaffected |
| Tenant's provider down | fails; never sent elsewhere |
| Budget used up | fails `budget_exceeded`; no cheaper model is substituted |
| Registry or database down | nothing is sent |

A failed task is not retried automatically and cannot be asked for again for the same message and kind (gap).
