# Reliability architecture

Extends what exists; no new service.

1. **Invariants in the database**: transactions, leases with fencing, idempotency keys, single-use grants, the recovery hold.
2. **Bounded calls**: every outbound call and query has a timeout; attempts are capped; unknown outcomes are not replayed.
3. **Bounded load**: connection, in-flight, rate and pending caps; per-tenant batch share.
4. **Detection**: metrics and logs per process, heartbeats, database figures, alert rules.
5. **Response**: runbooks, operator commands, incident records sealed into the evidence ledger.
6. **Recovery**: encrypted backups, restore that ends in a hold, journal replay, recorded exercises.

Logs and metrics are operational telemetry, not business records. Incidents that involve personal data are also recorded in the
Phase 26 governance register.
