# Post-Deployment Operational Assurance

| Field | Value |
|---|---|
| Document ID | P4-D35 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Defines what is watched after a release and how the decision is recorded. It extends doc 33; observability architecture itself is ADR-012 (PROPOSED) and Phase 3 doc 33.

- **Indicators:** availability, error rate, latency, resource saturation, queue backlog, workflow failure rate, database health, cross-tenant denial counts, authentication and token-verification failures (ADR-030 events), security anomalies, and cost.
- **Baseline first.** No numeric threshold or service-level objective is proposed because no service has produced a measurement. The first release must measure itself, then the owner approves thresholds with the evidence.
- **Window and roles.** A fixed observation window per release class; a named person watches it; the decision (accept, hold, recover) is recorded with the indicator values. Until a second person exists the same person ships and watches, which is recorded as a limitation.
- **Release comparison.** Indicators are compared with the previous release over the same period type, tagged with release identity so a regression can be attributed to an artifact.
- **Security signals to alert on:** spikes in `tenant token rejected: bad-signature` or `unknown-kid` (forgery attempt or key problem), any cross-tenant access attempt, privilege changes, deployment of a digest not in a valid manifest.
- **Evidence:** indicator snapshots and the decision are attached to the release record (doc 37). Logs and traces carry the commit and release id and must not carry secrets or customer content (Phase 3 doc 33).

**NOT VERIFIED: there is no running service, no metrics system and no alerting.**
