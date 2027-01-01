# Resilience

| Pattern | Where |
|---|---|
| Timeouts | database, outbound transport, sign-in, models, agent tools, HTTP server |
| Bounded retries with jitter | event delivery, AI, connectors, actions |
| Circuit breaker | per AI model; per action destination (pause) |
| Bulkheads | separate process per surface; separate pool per role; separate loop per kind of work |
| Backpressure | pending cap, in-flight and connection limits, batch claims. Refused, not dropped |
| Degradation | AI off → people work; scanner off → files stay closed; receiver paused → waits |
| Never degraded | authorization, row security, signature checks, the recovery hold |
| Shutdown | stop accepting, finish, close pools; forced after 15 s at the edge |

Loops within the worker share one Node process: a blocked event loop stops them all, which the health check reports.
