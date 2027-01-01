# Errors and retry

Retried: rate limit, 5xx, timeout, network: exponential with full jitter, at least `Retry-After`, at most an hour, six attempts per page. Not retried: 401, 403, 404, invalid response, blocked address, no credential. All calls are reads, so there is no unknown external effect. Five consecutive failures: degraded, and a five-minute pause.

Recovery: fix the cause, then **Check again** and **Read everything now**.
