# CI Workflow Security Standard

| Field | Value |
|---|---|
| Document ID | P4-D18 |
| Status | PROPOSED |
| Created | 2026-12-20 |

Enforced by `tools/ci/check_workflows.py` (CI step `verify`, tests in `tools/ci/tests`). It is a line-oriented reader for block-style workflows, not a YAML parser; it fails closed (WF-00) when the layout is not recognised, so a workflow in an unusual style fails rather than passes unexamined.

| Rule | Requirement | Reason |
|---|---|---|
| WF-01 | Every `uses:` pinned to a full 40-character commit SHA (or a local path, or a docker digest), with the version in a comment | Mutable tags can be moved by an attacker |
| WF-02 | Top-level `permissions` present and not `write-all` | Default token is broad |
| WF-03 | Each job declares its own `permissions` | Least privilege per job |
| WF-04 | Each job has `timeout-minutes` | Hung or abused runners |
| WF-05 | No `pull_request_target` | Runs untrusted code with secrets and write access |
| WF-06 | No untrusted event field (PR title, branch name, commit message, issue body) interpolated into a `run:` script; pass it through `env` | Workflow script injection |
| WF-07 | `actions/checkout` sets `persist-credentials: false` | Token left on disk for later steps |
| WF-08 | No secrets referenced in a workflow that runs on pull requests | Fork code must not see secrets |
| WF-09 | No `continue-on-error` (other than `false`) | A failed gate must not turn green |

Fail-closed structure (WF-00): YAML anchors, aliases, merge keys, and flow-style `steps`/`jobs` or `uses`/`run` inside braces or brackets are refused, because a line-oriented reader cannot see through them (self-review finding, doc 44). Test skips are checked separately by `tools/ci/check_no_skips.py` (SK-01).

Other settings in the current workflow: `push` limited to `main`, `pull_request` for the rest (no duplicate runs); concurrency cancels superseded runs except on `main`; no caches (no poisoning path); no artifacts; no secrets exist. Separation of untrusted validation from release and deployment is not yet needed because no release or deployment workflow exists; when one is added it must be a separate workflow on protected refs only, and this linter must be extended for it (for example, rules for `environment:` and `id-token: write`). **Not verified:** that GitHub applies any of this; the linter checks the file, not the host.
