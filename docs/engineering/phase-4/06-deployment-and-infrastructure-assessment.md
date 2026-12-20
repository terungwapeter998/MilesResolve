# Deployment and Infrastructure Assessment

| Field | Value |
|---|---|
| Document ID | P4-D06 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## What exists

Nothing deployable. No Dockerfile, Compose file, Terraform, Kubernetes manifest, environment configuration, health or readiness endpoint, deployment script, container registry or hosted environment (searched the whole tree). The only running database is a developer workstation PostgreSQL service listening on all interfaces (`listen_addresses = '*'`, host rules admit loopback only); the owner fix is in Phase 3 document 45 and has not been confirmed.

## What is approved

ADR-001 modular monolith. ADR-017: API, worker, dispatcher and scheduled jobs from one image, with a deployment test that the API cannot load write credentials. ADR-027: single region, multiple zones. Not approved: ADR-008 (AWS and Terraform are only a candidate), ADR-014 (secrets and object storage), ADR-015 (containers).

## Consequences for Phase 4

No cloud provider, orchestrator, service mesh or deployment platform is assumed. No environment is created. Deployment, environment, IaC and container controls are therefore designed as standards (docs 27 to 35) and cannot be verified; the exit gates that depend on them are NOT VERIFIED, not passed. A real deployment verification is possible only after the owner approves ADR-008 and ADR-015 and authorizes a target.
