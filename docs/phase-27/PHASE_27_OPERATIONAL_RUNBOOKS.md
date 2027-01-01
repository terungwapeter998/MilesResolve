# Runbooks

Never exercised. For any incident: `incident-open`, keep notes, change one thing at a time, verify before closing.

## RB-01 Requests failing
Find the surface and `code` in logs; check database health, then the last release (`version`). For `overloaded`, find the slow
dependency before raising `MR_MAX_IN_FLIGHT`. Resolved when the ratio stays below 0.5% for an hour.

## RB-02 Worker stalled
`/healthz` names the loop. Check its dependency and locks in `pg_stat_activity`. Restart the worker; leases make redo safe.
Check for `unknown` actions afterwards.

## RB-03 Database saturation
Group `pg_stat_activity` by user and state; cancel the offending query, not the server. Reduce `MR_POOL_SIZE` or processes.

## RB-04 Events parked or delayed
Read the error code; fix the cause; resolve parked deliveries with the operator command. Do not delete them.

## RB-05 AI unavailable or costly
Breaker and key alerts: check the provider, rotate a refused key, remove a key file to switch a provider off. Work waits for
people. For spend, see `ai-admin spend`.

## RB-06 Actions unknown or destination paused
Ask the receiver what happened, record it, never resend blindly. Fix the destination, reset the breaker.

## RB-07 Backup
Run `backup.sh`, record it. A failed or missing backup is high until one succeeds. Drill a restore quarterly.

## RB-08 After a restore
Follow the disaster recovery plan, steps 9–19. Do not release the hold to "see if it works".

## RB-09 Evidence integrity failure
Preserve the database and anchors; change nothing; treat as a security incident.

## RB-10 Secrets, certificates, DNS
Run `security-check`. Replace the file or certificate and restart the affected process. Only the database certificate warns
before expiry: move `deploy/secrets/pg` away, run `certs.sh`, restart everything. DNS and public certificates are unwatched.

## RB-11 Connector needs sign-in or webhooks waiting
Replace the credential; check `MR_CONNECTOR_SECRETS_DIR` and the worker.

## RB-13 Alerting silent
The watchdog stopped arriving: check Prometheus targets, then Alertmanager logs and the address files.

## RB-14 Disk and clock
Free disk by removing old backups that are already copied elsewhere, never database files. Restore time synchronisation.

## RB-12 Suspected security incident
Revoke sessions or suspend, rotate, preserve logs, open a governance incident if personal data is involved.
