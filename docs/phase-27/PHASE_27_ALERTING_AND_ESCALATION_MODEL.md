# Alerting and escalation

| Severity | Meaning | Response (proposed) |
|---|---|---|
| critical | customers affected, integrity or security at risk | immediately, any hour |
| high | will become critical if left | within an hour |
| medium | degraded, contained | next working day |
| low | cleanup | planned |
| info | expected change to confirm | read |

Routing is written (`deploy/monitoring/`, `--profile monitoring`) and unrun; it needs destination addresses. There is no named
responder. Escalation to a second person is undefined until someone is
named. Alerts added in Phase 27 carry severity and a runbook; most earlier alerts have a summary only.

Each new alert: trigger is its expression in `deploy/alerts.yml`; impact, mitigation and resolution are in its runbook.
False positives: burn alerts at very low traffic; `WorkerLoopStalled` after a clock jump; `NoRecentBackup` where backups are
taken but not recorded. Suppress during a planned restore with an Alertmanager silence, once one exists.

**Not covered by any rule:** certificate expiry, DNS, secret expiry, disk free, connector sync age, rate-limit rejections,
backup job failure (only absence of a record).
