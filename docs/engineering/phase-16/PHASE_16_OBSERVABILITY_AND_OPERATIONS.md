# Operations

Metrics: `mr_authz_decisions_last_hour{outcome}`, `mr_authz_requests_pending`, `mr_authz_grants_issued_last_hour`, `mr_authz_grants_revoked_last_hour`. Alerts: four, in `deploy/alerts.yml`; thresholds are guesses.

Not measured: latency, approval time, step-up failures.

**Turn enforcement on:** add a rule for `action.execute` with enforce. Then, per action: approve it, the requester asks for authorization and releases it, the worker sends.

**Turn it off:** add a newer rule with enforce off.

**An action is not being sent:** open its authorization decision and read "Standing in the way now". An enforced retry whose grant was revoked stays in `retrying` until a person stops it.
