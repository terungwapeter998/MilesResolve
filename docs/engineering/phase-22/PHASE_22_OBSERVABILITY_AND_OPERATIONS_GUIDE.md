# Operations

Logs: `integration.validate`, `integration.sync`, `integration.run_failed`, `provider_webhook.rejected|unreadable|failed`. Gauges: `mr_integration_installations`, `_syncs_open`, `_syncs_failed_day`, `_webhooks_waiting_seconds`. Alerts: `ConnectorNeedsSignIn`, `ConnectorWebhooksWaiting`. Screen: Connectors.

No traces, latency histograms, rate-limit consumption or dashboards.

**Secrets:** API credential in `deploy/secrets/connectors/<workspace>/<connector>.<account|default>.<name>`; webhook secret, same naming, in `deploy/secrets/connections/`. Set `MR_CONNECTOR_SECRETS_DIR=/srv/connector-secrets` on the worker.
