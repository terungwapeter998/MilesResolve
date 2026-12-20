# Environment Separation and Deployment Governance

| Field | Value |
|---|---|
| Document ID | P4-D30 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Environments

| Environment | Exists | Purpose | Data |
|---|---|---|---|
| Local development | yes | Developer machine | Synthetic only |
| Automated test | yes (CI and temporary local clusters) | Suites | Synthetic only; destroyed after each run |
| Staging | no | Pre-release verification | Synthetic or approved anonymised data |
| Production | no | Customers | Real data; blocked until Phase 3 conditions are met |
| Review environments | no | Not created: no demand | n/a |

No permanent environment is created speculatively. Production and staging require ADR-008 and ADR-015 and an owner authorisation of a target.

## Separation requirements (when environments are created)

Separate credentials, service identities, deployment permissions, configuration, data stores and network boundaries per environment; a staging identity cannot read production and vice versa; production data is never copied to a lower environment without an approved data-protection procedure (Phase 3 doc 24); local tooling has no production endpoints in any default. ADR-027: single region, multiple zones; every tenant carries a region attribute (46 D-3).

## Deployment record

Each deployment records: target environment, actor or workload identity, source commit, artifact digest, approval record, configuration version, time, result, and verification result (doc 33). The release manifest supplies the first five; the rest come from the deployment system.

## Strategy

None is selected. Rolling, blue-green, canary and controlled replacement are compared when the first target is known. Zero-downtime is not claimed: it would need the application, database migration pattern (expand and contract) and infrastructure to be built and tested together. **Deployment governance is NOT VERIFIED: no deployment can occur and none has.**
