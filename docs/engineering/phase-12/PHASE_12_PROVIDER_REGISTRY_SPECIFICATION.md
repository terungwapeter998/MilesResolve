# Phase 12 — Provider registry

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

`ai.provider(id, state, reason, operator, updated_at)`. States: CONFIGURED, ACTIVE, DISABLED, RETIRED. ACTIVE needs a passed
evaluation by one of its models. Anything but ACTIVE receives nothing, checked before every request including retries.
**Absent from the brief's model:** accounts, endpoints, per-provider regions, DEGRADED, health probes, more than one key per
provider. The set of providers is fixed in code; adding one is a release.
