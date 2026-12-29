# Rollback and Recovery Engineering

| Field | Value |
|---|---|
| Document ID | P4-D34 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Rollback is not assumed safe. Each row says what can be reversed and what cannot. Nothing has been exercised because nothing is deployed.

| Failure | Safe action | Not safe | Verify after |
|---|---|---|---|
| Failed application deployment, no migration involved | Redeploy the previous artifact by digest | n/a | Digest, readiness, smoke checks |
| Failed or partial migration | Forward-fix or run the declared recovery; stop deployments; restore point if data changed | Re-running a non-idempotent migration; reverting code alone | Schema equals the expected version; tenant isolation catalogue; data checks per tenant |
| Invalid configuration | Revert the configuration version (it is versioned) | Editing a live value by hand | Configuration validation passes |
| Broken dependency or artifact defect | Revert the lockfile or release; redeploy previous digest | n/a | Reproducibility script, suites |
| Failed infrastructure change | Re-apply the previous reviewed state; check drift | Applying an unreviewed hotfix | Plan shows no drift |
| Vulnerability found after release | Patch release by the security class; contain first (disable feature, rotate secrets) | Quiet fix without a record | Scanner and tests |
| Performance regression | Roll back if rollback is safe for the change; otherwise forward-fix | Rolling back past an expand-and-contract boundary | Latency and saturation against baseline |
| Cross-tenant isolation regression | **Stop and contain first**: take the affected path out of service, preserve evidence, then Phase 3 incident procedure | Continuing deployment; assuming the previous version is clean | Both isolation suites and a data exposure assessment |
| Failed integration rollout | Disable the connector, keep other tenants running | Retrying side-effecting calls without idempotency | Reconciliation |

Irreversible business operations (money movement, messages sent) are never reversed automatically; compensation is a separate, authorised workflow. Recovery is complete only when service health, data integrity, tenant isolation, workflow consistency, event processing, database state, artifact identity and audit evidence have all been verified (doc 33), not when the old version runs.

Restore drills are required by ADR-027 before any real data exists; none has been run.
