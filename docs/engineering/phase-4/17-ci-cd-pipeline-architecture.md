# CI/CD Pipeline Architecture

| Field | Value |
|---|---|
| Document ID | P4-D17 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

The nine logical stages mapped to the workflow in `.github/workflows/security.yml`. Stages without a corresponding artifact are not built, to avoid fragmenting a pipeline that has nothing to deploy.

| Stage | Realised in | State |
|---|---|---|
| A Change intake | `pull_request` trigger, template, workflow linter (WF-xx) | Implemented |
| B Source quality | `verify`: `tsc`, architecture check | Implemented; no linter or formatter |
| C Functional | `verify`: unit and architecture tests | Implemented |
| D Security | `secrets`, `tenant-isolation` | Implemented; no SAST, container or IaC scanning (nothing to scan) |
| E Database and contract | `check_migrations.py`, migration run inside the signed-context suite | Implemented for migrations; no API or event contracts exist |
| F Build and package | `check_pack_reproducible.py` packs twice; real SBOM and manifest are produced by hand for evidence | Partial: no release build job |
| G Release authorization | `validate_manifest.py` refuses a candidate without approvals | Validator implemented; no release workflow |
| H Deployment | none | Not defined: no target, no authority |
| I Operational assurance | doc 33, 35 | Standard only |

## Trust transitions in the workflow

Untrusted code (pull requests) gets `contents: read` and no secrets. Nothing privileged exists. The evidence job runs `always()` so failures are recorded, and uploads a file that contains only an allow-list of variables. A required check that cannot run (provider outage, scanner unavailable) leaves the pull request unmergeable: there is no `continue-on-error` anywhere, and linter rule WF-09 now rejects it.

Failure behaviour: missing lockfile, failed `npm ci`, a missing migration header, an unregistered module directory, a missing `GITHUB_SHA` all fail closed (exit non-zero). Provider outages are covered in doc 36.
