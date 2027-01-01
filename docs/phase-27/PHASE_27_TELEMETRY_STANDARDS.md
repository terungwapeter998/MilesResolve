# Telemetry standards

- Names are dotted (`event.parked`); gauges `mr_<area>_<thing>`. Values are codes and counts, never free text.
- Identifiers stay distinct: request/trace id, span id, event id, operation id, workflow run id.
- Never a tenant, person, address, secret or message as a metric label. Labels are allow-listed.
- Tenant and record ids may appear in log fields for diagnosis; log access is therefore restricted.
- **Cost and cardinality**: labels are bounded code sets; only failed or slow (> 1 s) requests are written out. Nothing buffers:
  metrics are held in memory and pulled, logs go to stdout.
- **Backend down**: work continues. No log rotation or retention is configured by the repository.
