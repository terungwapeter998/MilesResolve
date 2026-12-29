# Deployment Verification Standard

| Field | Value |
|---|---|
| Document ID | P4-D33 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

A deployment command returning success is not a healthy release. Verification is defined here and cannot be run yet.

| Check | Pass condition | When |
|---|---|---|
| Artifact identity | Running digest equals manifest digest | Immediately |
| Startup and readiness | Each process role (API, worker, dispatcher, jobs) reports ready within the configured time | Immediately |
| Credential separation (ADR-017) | API process cannot load write credentials; worker can; proven by a test, not by configuration reading | Immediately |
| Database | Connectivity; expected migrations applied and no pending or failed ones; row security forced on tenant tables (FF-07 catalogue on the live schema) | Immediately |
| Authentication and tenant authorization | Two synthetic tenants: A cannot read, write, list or reference B; a forged, expired or missing tenant token is refused (ADR-030) | Immediately |
| Critical operations | Smoke operations for the product's critical flows once they exist | Immediately |
| Queues and workflows | Backlog and failure counts within baseline; no duplicate execution | Window |
| Integrations | Connectivity checks where integrations exist | Window |
| Error rate, latency, saturation | Compared with the previous release over a stated window; **thresholds are set only after a baseline is measured and are not invented here** | Window |
| Security events | No unexpected cross-tenant denials, authentication anomalies or privilege events | Window |

## Decision

Release health is decided by named indicators and a fixed window: continue, hold, or recover (doc 34). Automated rollback requires deterministic thresholds, an observation window, a limit on retries to prevent loops, and a statement that rollback is safe for this change (migrations make it unsafe). Verification must run against the deployed environment, never a local simulation presented as production. **NOT VERIFIED: no deployment exists.**
