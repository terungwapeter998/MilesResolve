# Retry, parking and redrive

Status: written by the development agent for this phase; not independently reviewed.

| Failure | Treatment |
|---|---|
| Connection loss, deadlock, serialisation, timeout, unrecognised error | retry |
| `PermanentError`, unknown version, contract violation, data or integrity error, permission refused | park at once |
| Worker process dies | counted by the claim; retried after the lease; parked at the limit |
| Tenant suspended | not claimed; no attempt used (a suspension between claim and handling uses one) |

Defaults: 8 attempts, exponential backoff from 5 s to 1 h with full jitter, lease 120 s. There is no overall deadline or cancellation.
A class 23 database error is treated as permanent; a handler racing on a unique key should handle it and not let it escape.

**Parked** (dead letter) keeps: event reference, consumer, tenant, attempts, error code, first and last failure time. No payload copy and no message text.

**Redrive** and **skip**: `events.resolve_parked(tenant, consumer, event, 'redrive'|'skip', operator, reason)`, role `mr_platform`, the operator must present their own live second-factor session and hold the active platform role; reason at least 20 characters. Each action is recorded permanently, and a parked row cannot change state without that record. Redrive repeats no database effect (none was committed). The event is never edited; an incompatible payload needs a consumer that accepts its version.
**Limits:** no time-bound privileged grant, fresh step-up or tenant-administrator path. Processed deliveries cannot be replayed.
