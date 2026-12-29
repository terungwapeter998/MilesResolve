# Engineering Exception and Bypass Governance

| Field | Value |
|---|---|
| Document ID | P4-D39 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Extends Phase 3 doc 38. Nothing in the tooling can be bypassed by a comment: the checkers have no ignore syntax, the secret scanner has no allow list, and test skips fail the build. The only legitimate route is a recorded exception.

## An exception contains

Identifier; the gate or rule; business and technical justification; compensating control; risk owner and approver (only the Project Owner can approve; an AI agent never can); scope (paths, release, or run); start; **expiry (default 30 days, maximum 90; a calendar date)**; reassessment; evidence of approval (the owner's words). It lives in the repository next to the rule's document, so expiry is visible in review.

## Enforcement of expiry

The release manifest's `approvalException` is rejected after its date. For other gates, a standing review of the exception list at each phase closeout and before each release is required; there is no scheduler yet, so **expired exceptions are not automatically detected outside the manifest**, and that gap is recorded.

## Known bypass routes and their control

| Route | Control | State |
|---|---|---|
| Push to `main` without a pull request | `main` protection | Absent today (observed) |
| Administrator override of a required check | "Include administrators" | Not set; one administrator |
| Edit the workflow to drop a job in the same PR | CODEOWNERS on `.github/`, linter, review | Review is self-review today |
| `continue-on-error`, skipped or focused tests | WF-09, SK-01 | Enforced in CI |
| Suppress a scanner finding | No ignore syntax | Enforced |
| Force-push over history | `main` protection | Absent |
| Merge with a failing or missing check | required checks | Not configured |
| Use a stale approval | approval bound to commit (manifest); stale-review dismissal (host) | Manifest enforced; host setting pending |
| Hotfix outside the process | A hotfix still needs a manifest, tag and 2 approvers or an exception | Validator enforced; no release path exists |

## In force

- SR-03 single administrator, accepted until the pilot (Phase 3): expires when the pilot begins.
- W-1 (ADR-002 waiver for M-TC1) closed 2026-12-20.
- No other Phase 4 exceptions exist. Residual: the tests and checks are self-reviewed (Gate 22).
