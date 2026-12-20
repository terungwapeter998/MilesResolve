# Production Deployment Authorization

| Field | Value |
|---|---|
| Document ID | P4-D32 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

**There is no production environment, no deployment workflow and no deployment credential. Production deployment is prohibited until all of the following exist and are approved by the owner.** This document says what "authorised" will mean.

## Preconditions (all required)

1. An approved ADR for the target and for how the deployment identity authenticates (short-lived, federated; no stored production credential in the repository or in CI secrets).
2. A manifest passing `validate_manifest.py` with `target: production`: attested provenance, signature, passing tests, CI run reference, and approvals meeting the class rule (RM-06, RM-07).
3. Artifact identity verified at deploy time: digest equals manifest; attestation and signature verified against the trust policy (doc 22); failure stops the deployment.
4. Configuration version validated (doc 28); migrations authorised separately (doc 25), never as a side effect of starting a service.
5. A protected environment: required approvers who are not the author, restricted to protected refs and tags, no pull-request trigger. Separation of duties needs a second person; until then production stays blocked (SEC-F06).
6. A recovery plan for the change class (doc 34) and a post-deployment verification plan with a window (doc 33).
7. Phase 3 conditions for real data are met (independent review, jurisdiction review, retention implemented).

## Workflow design rules (for the future release workflow)

Triggers: `push` of `v*` tags only, from protected refs. `permissions` minimal and per job; build job and deploy job separate, so the deploy job receives only a verified artifact reference. No `workflow_dispatch` input is used in a script. `environment: production` with required reviewers. Concurrency: one production deployment at a time. Every run writes an evidence record (doc 37). The linter must be extended with rules for these constructs before such a workflow is merged.

## Authority record

Each production deployment records: environment, workload identity, commit, digest, approvers, configuration version, time, result. A deployment not matching a valid manifest is an incident (Phase 3 doc 34).
