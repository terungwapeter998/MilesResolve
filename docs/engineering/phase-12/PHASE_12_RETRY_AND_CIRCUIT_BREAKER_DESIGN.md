# Phase 12 — Retry and circuit breaker

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

At most two tries per model, backoff with jitter, the provider's retry-after honoured up to 10 s, no new request after five minutes.
Breaker: per model, opens on five transient failures in a row for 30 s, then lets one probe through; a success closes it.
It is in memory, per worker process: several workers each learn separately, and a restart forgets. Opening is logged and alerted.
