# Repository and Branch Governance

| Field | Value |
|---|---|
| Document ID | P4-D11 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Branch model (proposal, ADR-P4-02)

Protected `main` with short-lived branches and pull requests. No long-lived release or hotfix branches: there is no release cadence and one developer. Release tags `vMAJOR.MINOR.PATCH` are cut from `main`. Hotfixes branch from the released tag only when a release exists to fix. Reason: team size one, no deployment, tests run in minutes.

## Rules for `main`

| Rule | Setting | Note |
|---|---|---|
| Pull request required | yes | Direct pushes blocked |
| Required status checks | `secrets`, `tenant-isolation`, `verify`; branch up to date | Checks must have run at least once before they can be required |
| Approving reviews | 1 required only when a second trusted person exists (SEC-F06). Until then 0, with the PR as the record | Recorded as risk acceptance SR-03 |
| Code-owner review | off until a second person exists | Otherwise it blocks every self-authored change |
| Force pushes, deletion | blocked | |
| Linear history, squash or rebase merge | yes | |
| Conversation resolution | required | |
| Administrators included | yes once a second person exists | With one administrator, "include administrators" would lock the owner out of merging their own PRs only if reviews are required |
| Signed commits | not required yet | Owner decision (E-F09); signing proves authorship, not safety |
| Tags `v*` | restricted to the owner; immutable once published | Via tag ruleset |

## Applying and verifying (requires `gh auth login`)

Commands are in Phase 3 document 45 section 2, and the payload must list the three checks. Read back with `gh api repos/terungwapeter998/milesresolve/branches/main/protection`; the public field `protected` flips from `false` to `true`. **Status today: `protected: false`, observed.**

## Branch and commit conventions

Branch names `area/short-description`; commits `type(scope): subject` with a trailer for attribution; a pull request links a finding or ADR. Revert by `git revert`, never history rewrite on `main`. Names and messages are never interpolated into shell scripts in workflows (linter WF-06).
