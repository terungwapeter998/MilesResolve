# Engineering Evidence and Audit Standard

| Field | Value |
|---|---|
| Document ID | P4-D37 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Evidence produced

| Evidence | Where | Attributable to | Retention |
|---|---|---|---|
| Source, review, decisions | git history, pull requests, `docs/` | commit, author | permanent (the repository) |
| Run record | `evidence.json` artifact: commit, repository, ref, run id and attempt, workflow, event, actor, runner image, Node, npm, Python and Git versions, job result | commit and run id | 90 days (`retention-days: 90`) |
| Test and scan output | Actions logs | run id | GitHub default; not guaranteed. Durable results are copied into `43` with command, time and exit code |
| Artifact identity | release manifest, SBOM | digest, commit | with the release (doc 23) |
| Approvals | pull request approvals, manifest `approvals` bound to a commit | actor, commit | permanent in git for manifests |
| Deployment records | none | n/a | to be defined with the first target |

`record_evidence.py` reads only an allow-list of environment variables, so a secret cannot be recorded by accident, and it refuses to write evidence without a full commit SHA.

## Access and exposure

The repository and its Actions logs are public (observed). Logs must therefore contain no secrets, tenant data or deployment details. Scanners and the recorder write counts and paths only. Evidence is read-only to everyone except the owner; no control prevents the owner altering a manifest in git other than review once a second person exists.

## Integrity limits

Evidence artifacts are not signed. Git history is rewritable by anyone able to force-push until `main` is protected. Evidence is therefore a record of what ran, not tamper-proof proof; signed attestations (doc 21) close part of this. The Phase 3 standard for security events and audit (doc 33 there) governs product audit logs and is not duplicated here.
