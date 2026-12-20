# Source Code Ownership and Review Standard

| Field | Value |
|---|---|
| Document ID | P4-D12 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Ownership

`.github/CODEOWNERS` assigns every path to the Project Owner (`@terungwapeter998`), with explicit entries for `.github/`, `security/`, `libs/`, `tools/`, `architecture/`, `docs/security/` and the dependency files, so that adding a second owner later is a one-line change per area. The module map is the domain registry: a module needs an owner, an allow list and a public `api/` directory before code may import it.

## Review requirements by change class

| Class | Examples | Required |
|---|---|---|
| Standard | docs, tests | CI green |
| Security-sensitive | `security/`, workflows, `.npmrc` | CI green; second reviewer when one exists; independent review of the area is outstanding (Gate 22) |
| Tenant identity, ownership, policy, cache keys, retrieval, authorization | `libs/tenant-context`, any `sql/` | High impact: both PostgreSQL suites green and a recorded migration header; security review reference |
| Dependency | `package*.json`, `.npmrc` | Lockfile diff reviewed; policy 19; ADR for the first of a new kind |
| Migration | `sql/*.sql` | `check_migrations.py` green; compatibility and recovery declared |
| Workflow or tooling | `.github/`, `tools/` | Linter green; tests for new rules; one seeded failure demonstrated |

A pull request author cannot approve their own change once two people exist. Until then the PR template, CI evidence and this register are the compensating record, accepted as SR-03. Stale approval: a new commit dismisses approvals (`dismiss_stale_reviews`). Reviewers use the template's evidence list, not memory.
