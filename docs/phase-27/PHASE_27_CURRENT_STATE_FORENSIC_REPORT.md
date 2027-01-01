# Current state

Read, not run. Branch `phase-11-knowledge`, last commit 8235f44 (Phase 18). Phases 19–27 are uncommitted and have never been
compiled, migrated or tested; earlier commit messages for 15–18 also say not run.

**Runtime.** Node 24 with type stripping; PostgreSQL 16 with forced row security. Processes: `ingest` (public), `console`,
`worker`, `ledger`, optional Keycloak and Caddy; a single-host Docker Compose file. No cache, message broker, replica,
second region, orchestrator or monitoring stack.

**Present before this phase.** Prometheus text metrics and `/healthz`, `/readyz`, `/metrics` on a loopback admin port; JSON log
lines; alert rules; lease-and-fence event delivery with parking and jittered backoff; AI circuit breaker and backoff; paused
action destinations; "unknown" outcomes never resent; intake rate, in-flight and connection limits; graceful shutdown;
backup and restore scripts.

**Missing before this phase.** Log severity, environment, version and request ids; request latency and error measurement;
detection of a stuck loop; container health checks; objectives; runbooks tied to alerts; incident records; encrypted backups;
any record that a backup or restore happened; protection against a restore re-sending or re-deleting; load and fault tools.

**Phase 0–26 verification.** Not performed as verification: nothing was executed. What is stated about earlier phases comes from
reading the code listed in the evidence matrix.
