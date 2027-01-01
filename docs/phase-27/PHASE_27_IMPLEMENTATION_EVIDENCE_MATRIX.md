# Evidence matrix

Status is "written" for every row: no row has execution evidence.

| Capability | Location |
|---|---|
| Correlation, redaction, severity, request measurement, heartbeats | `apps/shared/telemetry.ts` |
| Log fields, health endpoint | `apps/shared/runtime.ts` |
| Request instrumentation | `apps/console/main.ts`, `apps/ingest/main.ts` |
| Worker gate, heartbeats, traces, database gauges | `apps/worker/main.ts` |
| Recovery hold, incidents, actions, exercises, evidence capture | `libs/reliability/sql/001_reliability.sql` |
| Gate and figures | `modules/reliability/` |
| Operator commands | `apps/operator/cli.ts` |
| Alerts, objectives, dashboard | `deploy/alerts.yml`, `deploy/dashboards/` |
| Health checks | `deploy/compose.yaml` |
| Backup encryption, restore hold | `deploy/backup.sh`, `deploy/restore.sh` |
| Smoke, load, chaos | `tools/reliability/` |
| Unit tests (not run) | `apps/test/reliability.test.ts` |
| Earlier controls relied on | `libs/events/src/relay.ts`, `retry.ts`, `modules/ai-runtime/domain/rules.ts`, `modules/interaction/infrastructure/limiter.ts` |
