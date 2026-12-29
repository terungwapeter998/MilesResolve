# Dependency Governance Standard

| Field | Value |
|---|---|
| Document ID | P4-D19 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Satisfies Phase 2 FF-11 and ADR-P4-01. Every dependency, action, base image and downloaded binary is covered; today that is 3 npm packages and 3 actions (doc 07).

## Adding a dependency

A pull request that changes `package.json`, `package-lock.json` or `.npmrc` must state: purpose, why the standard library or an existing dependency is insufficient, source registry and exact name (check spelling against the registry page), version, licence, maintenance status, whether it runs at install time (install scripts stay disabled), whether it ships in an artifact or is development-only, and the owner. The first dependency of a new kind (runtime, native, code generator, build plugin, container base image) needs an ADR.

## Rules

| Rule | Mechanism |
|---|---|
| Exact versions, no ranges | `.npmrc` `save-exact=true`; review of the lockfile diff |
| Lockfile committed; installs use `npm ci` | CI `verify` |
| No install scripts | `ignore-scripts=true`; `npm ci --ignore-scripts` |
| Registry | `https://registry.npmjs.org/` only; no private or alternative registry; every `resolved` URL checked in review |
| Vulnerabilities | `npm audit` result recorded per change (0 at 2026-12-20). A scanner finding is never suppressed without a dated exception (doc 39) |
| Licences | Recorded in the SBOM when available; runtime dependencies: MIT, Apache-2.0, BSD or ISC (owner, 2026-12-29); anything else needs a new decision |
| Actions | Full commit SHA only, with the tag in a comment (linter WF-01); an action update changes the SHA and is reviewed like a dependency |
| Binaries and downloads | None permitted without a checksum recorded in the repository |

## Updates (policy; automation is not configured)

| Kind | Policy |
|---|---|
| Security patch | Prioritised by exploitability and exposure; same-day review for a reachable critical; compatibility tests are the full suite |
| Patch | Monthly batch |
| Minor | Quarterly, with changelog review |
| Major | By ADR |
| Rollback | Revert the lockfile commit; reproducibility script and full suite confirm the previous state |

Update bots (Dependabot or equivalent) are not enabled; enabling them is a repository setting and an owner action. A bot account that can open pull requests is a new contributor to be reviewed, not trusted by default.
