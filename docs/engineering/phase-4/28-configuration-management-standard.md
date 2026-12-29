# Configuration Management Standard

| Field | Value |
|---|---|
| Document ID | P4-D28 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Categories and authority

| Category | Example | Source of truth | In git? |
|---|---|---|---|
| Application code | all source | git | yes |
| Non-sensitive configuration | feature flags, limits, region name | versioned file per environment | yes |
| Sensitive configuration | keys, tokens, database URLs | secret store or KMS in production (ADR-014 pending), `.env.local` locally | never; `.env.example` lists names only |
| Environment-specific | endpoints, replica counts | per-environment config | yes (non-sensitive part) |
| Tenant-specific | entitlements, quotas, jurisdiction, region | tenant record in the database, changed through audited operations | no |

## Validation (design; to be implemented with the application)

At startup, and in CI before deployment, configuration is parsed against a schema; the process refuses to start on: a missing mandatory value, a malformed or unknown privileged setting, a key shorter than 32 bytes, a development-mode flag in production, a setting version newer or older than the code supports. An unrecognised setting is an error, not ignored. Validation never prints secret values.

The current repository has nothing to validate except `.env.example` (names only, 5 entries, scanned clean). No application reads configuration yet, so **no validation code exists and none is claimed**.

## Change control

Configuration changes are pull requests, reviewed, deployed through the same path as code, and logged with the actor and version; a rollback is a revert. Production-affecting changes follow doc 32. Per-tenant configuration changes are audit events (Phase 3 doc 33). No configuration may contain a platform-wide tenant-count ceiling; limits are per tenant entitlements and infrastructure capacity.
