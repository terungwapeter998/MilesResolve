# Deployment and rollback (never run)

1. Apply on a disposable copy first; the migration tool runs `db/manifest.txt`.
2. Confirm sign-in, intake, an AI task and an event publish still work.
3. Create `deploy/secrets/webhooks/` even if webhooks stay off: console and worker mount it.
4. Start `--profile api` only behind TLS.

Rollback: stop the API; drop triggers `webhook_fan_out` on `app.event` and `residency_ai` on `app.ai_attempt`; restore `verify_active_tenant` from tenant-context 002. Tables may stay. The old function serves every assigned workspace anywhere, so do not roll back where residency has been promised.
