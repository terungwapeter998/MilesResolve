# Existing CI/CD and Release Assessment

| Field | Value |
|---|---|
| Document ID | P4-D04 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Before this phase (commit `c06824c`)

One workflow, two jobs (`secrets`, `tenant-isolation`), triggers on every push and pull request, no job permissions, no timeouts. One GitHub run exists: id 50677988000, push to `main`, head `c06824c`, started 2026-12-20T20:47:46Z, finished 20:47:58Z (12 s), conclusion success, both jobs green on `ubuntu-24.04`, including the 47-case isolation suite.

## Now (commit `0aaffd2` and later, on branch `phase-4-first-increment`)

| Aspect | State |
|---|---|
| Triggers | `pull_request`, and `push` to `main` only. No `pull_request_target`, no `workflow_dispatch`, no schedule |
| Jobs | `secrets`, `tenant-isolation`, `verify` |
| Permissions | top-level `contents: read`; each job explicit; no secrets used anywhere |
| Third-party actions | `actions/checkout` v4.2.2, `actions/setup-node` v6.5.0, `actions/upload-artifact` v7.0.2, all by full commit SHA |
| Timeouts, concurrency | present; superseded runs cancelled except on `main` |
| Artifacts | `evidence.json` per run, 90-day retention |
| Fork safety | no secrets to expose; no privileged trigger |
| Release or deployment workflow | **none, deliberately** |
| Required checks | none configured on GitHub; `main` is not protected (observed) |
| Executed on GitHub | not yet: no pull request exists, so the rewritten workflow has never run |

Gaps: host enforcement (branch protection), first run of the new jobs, no release path, no environments. Duplicate workflow logic: none. Bypass: anyone with write access can push to `main` today because it is unprotected.
