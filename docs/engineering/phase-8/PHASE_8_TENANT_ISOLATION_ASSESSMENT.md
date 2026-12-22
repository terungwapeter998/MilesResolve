# Tenant isolation assessment

Status: written by the development agent for this phase; not independently reviewed. Developer testing, not independent assurance.

| Attempt (mandate 23.3) | Result | Evidence |
|---|---|---|
| Sender claims another tenant (body, header) | ignored | events_check "a tenant named in the body" |
| One tenant's secret on another's endpoint | 401 | events_check "forged, borrowed" |
| Read another tenant's events, deliveries, receipts | none visible | run_event_tests SQL cases |
| Write for another tenant | row security refusal | "ingress role cannot write" |
| Missing tenant context | refused | "no token, no events" |
| Event caused by another tenant's event | refused | "foreign cause" |
| Redrive another tenant's event | only an operator, recorded, keys only | "redriven only by a named operator" |
| Stale context between jobs | each delivery has its own transaction and token | design; `withTenant` tests |
| Shared cache leak | not applicable: no cache | |

**Cross-tenant by design** (keys or routing only, each named in the catalogue checks): `mr_relay` and `mr_platform` on delivery keys; `mr_platform` on the redrive log, connections, holds, erasures and receipt metadata; `mr_maintenance` on receipt metadata, holds and the erasure log (content erase only); `mr_ingress` reading connection routing rows.
**Residual:** the `mr_ingress` and `mr_app` processes hold the token signing key, so a compromised host can act as any tenant (existing Phase 5 property).
