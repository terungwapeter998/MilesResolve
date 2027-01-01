# Reliability

Designed, untested: durable jobs with checkpoints and leases, bounded jittered retry, pause after repeated failure, idempotent writes. Absent: bulkheads per provider, circuit breaker beyond the pause, dead-letter replay (a failed read is simply requested again), graceful drain of an in-flight call beyond the loop ending after it.
