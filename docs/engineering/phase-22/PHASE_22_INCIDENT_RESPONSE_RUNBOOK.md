# Incidents

- **Credential exposed:** revoke at the provider first; replace the file; Check again.
- **Webhook secret exposed:** rotate at the provider; keep the old as `.previous` only while needed, not after exposure.
- **Bad or compromised adapter:** `UPDATE integration.connector SET state = 'withdrawn' WHERE connector = '<id>'`.
- **Wrong data brought in:** suspend; remove the installation (deletes its records).
- **Preserve:** ledger entries, `integration_sync`, logs.
