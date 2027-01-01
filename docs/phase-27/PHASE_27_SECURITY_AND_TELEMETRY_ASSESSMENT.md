# Security of operations and telemetry

Reviewed by reading only; not independently.

- Admin endpoints are unauthenticated: keep them off public networks.
- Logs may hold tenant ids: restrict and set a retention.
- Database traffic is TLS only in compose, with the certificate checked (unverified).
- Prometheus and Alertmanager are unauthenticated and published on loopback only. node-exporter mounts the host read-only.
- The hold can be placed only by a superuser and released only by an authenticated operator.
- Load and chaos tools are destructive in the wrong place: load refuses remote hosts unless told; chaos needs a declaration.
- Chaos records contain logs. Backups without age are readable by anyone with the file.
