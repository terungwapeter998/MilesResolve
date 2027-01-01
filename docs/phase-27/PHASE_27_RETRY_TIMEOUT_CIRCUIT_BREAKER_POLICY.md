# Retry, timeout, breaker

| Call | Timeout | Retry | Breaker |
|---|---|---|---|
| Database connect / statement / query | 3 / 10 / 12 s | by the caller's loop | — |
| Event handler | lease 120 s | 8 attempts, 5 s–1 h full jitter, then parked | — |
| AI model | per model | backoff | per model |
| Outbound action | transport | definite failures only; unknown never | per destination |
| Connector | transport | retryable statuses with backoff | installation state |
| Intake request | 10 s (headers 5 s) | sender's | in-flight cap |

Rules: retry only what is idempotent or known not to have happened; cap attempts; add jitter; one layer retries. Per-tenant
breakers exist only where the thing is per tenant (destinations, installations); AI breakers are per model across tenants.
