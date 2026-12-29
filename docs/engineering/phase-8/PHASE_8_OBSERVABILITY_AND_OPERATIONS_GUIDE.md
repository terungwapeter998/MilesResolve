# Observability and operations

Status: written by the development agent for this phase; not independently reviewed. Both processes write JSON log lines and serve `/healthz`, `/readyz` and `/metrics` (Prometheus) on an admin port. Alert rules are in `deploy/alerts.yml`. No Prometheus has scraped them, and there is no distributed tracing.

Log names (fields are ids and codes): `ingest.accepted|duplicate|quarantined|rejected|failed`, `event.processed|retry|parked`.
Trace a request by `correlation_id` on receipt and event.

Backlog, as `mr_relay` (tested):
```sql
SELECT consumer, state, count(*) AS deliveries, count(DISTINCT tenant_id) AS tenants,
       extract(epoch FROM now() - min(created_at))::int AS oldest_seconds
FROM app.event_delivery WHERE state IN ('pending', 'parked') GROUP BY consumer, state ORDER BY consumer, state;
```
Alert thresholds are starting values, not agreed service levels.

## Configuration
`PGHOST`, `PGPORT`, `PGDATABASE`, `PGSSLMODE=require`, `MR_PASSWORD_FILE_<ROLE>`, `MR_TOKEN_KEY_FILE`, `MR_TOKEN_KID`, `MR_ADMIN_PORT`, `MR_ADMIN_HOST`.
Intake: `MR_SECRETS_DIR`, `MR_PORT`, `MR_HOST`, `MR_TLS_CERT_FILE`, `MR_TLS_KEY_FILE`, `MR_MAX_PENDING_PER_TENANT` (100000), `MR_MAX_PER_IP_PER_MINUTE` (1200), `MR_MAX_IN_FLIGHT` (200), `MR_MAX_CONNECTIONS` (1000).
Worker: `MR_POLL_MS` (1000), `MR_HOUSEKEEPING_MS` (60000).

## Apply
`python tools/db/migrate.py` then `python tools/db/provision.py <secrets directory>` (`deploy/README.md`). Tested on an empty
cluster with no test fixture.

## Operator actions
As `mr_platform`, inside a transaction, present your own second-factor session first:
```sql
BEGIN;
SELECT set_config('platform.session_id', :'session', true), set_config('platform.session_secret', :'secret', true);
SELECT events.resolve_parked(:'tenant', :'consumer', :'event', 'redrive', :'me', 'reason of at least twenty characters');
-- or: SELECT app.erase_content(:'tenant', :'receipt', :'me', 'data subject request reference and check');
-- or: INSERT INTO app.content_hold (tenant_id, receipt_id, operator, db_user, reason) VALUES (:'tenant', :'receipt', :'me', '', '...');
--     UPDATE app.content_hold SET released_at = now(), released_by = :'me' WHERE id = :'hold';
COMMIT;
```
The secret is a live credential: do not put it in shell history or a script. No command-line tool or screen wraps this yet.
