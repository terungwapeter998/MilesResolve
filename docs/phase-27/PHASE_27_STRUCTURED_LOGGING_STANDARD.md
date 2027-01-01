# Structured logging

One JSON object per line: `at`, `severity` (info, warn, error), `service`, `environment`, `version`, `trace_id`, `span_id`,
`name`, then fields (`code`, `consumer`, `eventId`, `tenantId`, `attempt`, `surface`, `class`, `latency_ms`).

Severity comes from the event name. Sensitive field names are masked and long strings cut; this is a backstop, not a licence to
log data. Errors are logged as codes, never messages. Operator command line tools print tables and are not structured.
`component`, dependency name and failure category are carried by `name` and `code`, not as separate fields.
