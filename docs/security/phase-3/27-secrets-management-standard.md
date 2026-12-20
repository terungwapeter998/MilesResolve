# Secrets Management Standard

| Field | Value |
|---|---|
| Document ID | P3-D27 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

| Secret | Held by | Rotation | On leak |
|---|---|---|---|
| Database credentials | Each workload | 90 days or dynamic | Revoke, rotate, review queries |
| API keys and OAuth client secrets | API or worker | Provider policy | Revoke at provider |
| Webhook signing secrets | Intake | On change, with overlap | Rotate, review received events |
| AI provider credentials | Worker | 90 days | Revoke, review usage and cost |
| Storage credentials | API, worker | Short-lived | Revoke |
| Encryption and signing keys | KMS | See 26 | Rotate, assess exposure |
| Deployment credentials | Pipeline | Short-lived identity, none static | Disable, audit deployments |

Never in source, frontend bundles, logs, exception traces or across tenants. Injected at runtime. Ignore rules and `scan_secrets.py` are preventive only.

## ADR-030 signing-key custody (46 D-2)

Production: managed secret store or KMS, product not yet chosen. CI: fresh random key per run, none stored. Local: gitignored `.env.local`, key from `openssl rand -hex 32`, only `.env.example` committed. Rotation: `CURRENT_KEY_ID` signs and verifies, `PREVIOUS_KEY_ID` verifies only, for at least token lifetime plus skew.

## Incident revocation

Revoke first, rotate, search use since exposure, assess tenants affected, record, then clean history. Removing a commit does not unleak a secret.
