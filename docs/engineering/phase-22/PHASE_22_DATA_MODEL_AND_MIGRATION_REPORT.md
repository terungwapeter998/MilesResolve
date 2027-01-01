# Data and migration

`libs/integration/sql/001_integration.sql`, after workspace in the manifest: `integration.connector`; `app.integration_installation`, `integration_sync`, `external_record`, `integration_mapping`, `integration_webhook`. Forward only; **never applied**.

Retention: missing records 30 days; removal of an installation deletes its records. Receipts and jobs are kept without limit. **Erasing a customer does not erase matching external records.** No usage metering.
