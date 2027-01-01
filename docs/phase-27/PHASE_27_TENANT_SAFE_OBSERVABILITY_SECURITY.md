# Tenant-safe observability

- Admin endpoints listen on loopback by default; compose binds them inside the network and publishes no port. They have no
  authentication: anyone on that network can read metrics.
- Metrics are platform aggregates. Platform incident and exercise tables are not granted to the application role; only the
  recovery hold is readable by it.
- Access to logs and dashboards is the host's access control. The platform does not audit who reads them.
- A cross-workspace diagnostic query goes through operator functions with an authenticated session.
