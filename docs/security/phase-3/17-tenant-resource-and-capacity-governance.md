# Tenant Resource and Capacity Governance

| Field | Value |
|---|---|
| Document ID | P3-D17 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

## Position

- **No arbitrary platform-wide tenant-count ceiling** in code, schema, licensing or configuration. Identifiers are UUIDs; no per-tenant database, role or deployment by default.
- This is not unlimited capacity. **No tenant population is claimed as supported**; none has been measured.

## Controls

| Resource | Measure | Per-tenant control |
|---|---|---|
| API requests | Rate and latency | Rate limit |
| Concurrency | In-flight requests | Concurrent cap |
| AI usage | Tokens and cost | Budget and cap |
| Workflows | Running and waiting | Concurrency cap |
| Integrations | Provider calls | Throughput within provider limits |
| Storage and uploads | Bytes, file size | Quota and size limit |
| Background work and queues | Depth and age | Fair scheduling per tenant |
| Database | Connections, query time | Statement timeout; pooled connections |
| CPU and memory | Saturation | Workload limits |
| Analytics | Query cost | Time bound, async |

**Distinguish:** platform capacity; contractual entitlement; resource quota; temporary throttling; abuse prevention; fair use. Each has a separate setting and reason code.

## Scaling

Add stateless API and worker instances; then read replicas; then partition large tables by tenant hash; then move heavy tenants to their own database (13). Scan cost of catalogue checks and migrations grows with tables, not tenants.

## Verification required before any capacity claim

A capacity model (MRS-SYS-010), load tests with skewed tenants, a noisy-neighbour test, and recorded limits.
