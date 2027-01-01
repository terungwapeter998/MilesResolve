# Phase 23: observability and operations

Worker gauges (not yet run): `mr_config_versions{state}`, `mr_config_deployments_last_hour{environment,action}`.
Alert: `ConfigurationRolledBackOrSuspended` in `deploy/alerts.yml`.
Not built: validation and compilation failure counts, simulation counts, approval waiting time (see Phase 16's
figures), publication latency, traces, dashboards. Publication failures are visible only as HTTP errors.

Investigating a change: open the configuration for its deployments (who, when, why), then the Phase 16 request and
the Phase 19 record.
