# Deployment

1. On a disposable database apply all migrations and run the existing suites.
2. `mkdir deploy/secrets/connectors` (compose mounts it).
3. Deploy console, worker, intake together.
4. Leave `MR_CONNECTOR_SECRETS_DIR` empty until the tests pass.

**Roll back:** unset the variable; set registry rows to `withdrawn`; or redeploy the earlier images. The migration is forward only. Never rehearsed.
