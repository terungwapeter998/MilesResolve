# Runbooks (never exercised)

## Open a region
`region-add`, `region-state <id> validating`, check the installation, then a second operator: `region-state <id> active "<what was checked>"`. Then `region-here <id>`, once: it cannot be changed.

## Assign a workspace
`profile-add`, `profile-approve` (second operator), `assign-region`, `assign-approve` (second operator).

## Disable a region
`region-state <id> disabled`, then stop its worker.

## Enable webhooks and the API
`openssl rand -hex 32 > deploy/secrets/webhooks/master`, set `MR_WEBHOOK_KEY_FILE=/srv/webhook-keys/master`, start with `--profile api`, behind TLS.

## Webhooks not moving
Check the worker, the key file setting and the recovery hold; the Developers screen shows each answer.

## Leaked API key
Developers → Revoke, or Replace all keys. Read `app.api_request` for what it did (30 days).

## Leaked webhook master key
Replace the file, restart console and worker, and have every workspace rotate its address secrets to learn the new ones.

## After a restore
Keys revoked since the backup are live again: revoke them before releasing the hold.
