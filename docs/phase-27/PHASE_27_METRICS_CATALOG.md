# Metrics

| Metric | Type | Labels | Source |
|---|---|---|---|
| `mr_events_total{name="http.request"}` and its latency buckets | counter | surface, class, reason | edge processes |
| `mr_events_total` (other names) | counter | reason, consumer, code, state, provider, tool | all |
| `mr_loop_age_seconds` | gauge | loop | worker |
| `mr_db_connections`, `mr_db_connection_limit`, `mr_db_size_bytes` | gauge | — | worker |
| `mr_db_deadlocks_total`, `mr_db_rollbacks_total` | gauge | — | worker |
| `mr_recovery_hold` | gauge | — | worker |
| `mr_incidents_open` | gauge | severity | worker |
| `mr_exercise_age_seconds` | gauge | kind | worker |
| `mr_backlog`, `mr_backlog_oldest_seconds` | gauge | consumer, state | worker |
| `mr_ai_*`, `mr_operations_*`, `mr_workflow_*`, `mr_policy_*`, `mr_authz_*`, `mr_support_*`, `mr_continuity_*`, `mr_integration_*`, `mr_governance_findings`, `mr_security_check_failing`, `mr_analytics_sources`, `mr_config_*` | gauge | per area | worker |
| `mr_ledger_*` | gauge | — | ledger |
