# Engineering Platform Audit (Self-Adversarial Review, NOT Independent)

| Field | Value |
|---|---|
| Document ID | P4-D44 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

**This is not an independent review.** The same agent designed, built and is now attacking these controls, with the same blind spots. It does not satisfy Gate 22 or Phase 3 Gate 18. It records what an adversarial second pass found, so that a real reviewer starts from a better place. A human or an external party who did not write the tools must repeat it.

## Method

Re-read each gate tool looking for ways to make it report success while the property it guards is false; ran the tools on adversarial input; added a failing test for each defect before fixing it, then mutated the fix to confirm the test catches its removal.

## Defects found in the platform's own controls (all fixed, each with a failing test first)

| ID | Defect | Effect before the fix | Fix and test |
|---|---|---|---|
| SR-A | Workflow linter was a line reader and ignored YAML anchors, aliases, merge keys and flow-style steps | `steps: [{uses: actions/checkout@v4}]` produced no violation | WF-00 fails closed on those constructs; 2 tests |
| SR-B | Workflow linter did not see `continue-on-error` | A failed security job could turn green | WF-09; 1 test |
| SR-C | Migration linter skipped dollar-quoted bodies | `DO $$ BEGIN DROP TABLE … END $$;` passed | Bodies are scanned; MG-08 refuses unreviewed `EXECUTE`; 3 tests |
| SR-D | Architecture checker did not treat links as a risk | A symlink or junction inside a module could hide an import path | FF-00 on any link; 1 test (my first version of the test skipped itself where links cannot be made, which is the gap SR-G then closed) |
| SR-E | An `approvalException` had no expiry check | An exception stayed valid forever | Rejected when expired or unparseable; 1 test, mutation caught |
| SR-F | Approvals were not tied to a commit | An approval for an old commit counted for a new one | Approval must name `source.commit`; 1 test, mutation caught |
| SR-G | Nothing stopped a green run that skipped tests | `.skip`, `todo`, `.only`, `expectedFailure` exit 0 | `check_no_skips.py`; it found one real `t.skip` in the architecture tests, now a failing path; 5 tests |

Observation: 7 defects in 4 existing controls (workflow linter, migration linter, architecture checker, release validator) plus 1 missing control (skipped tests); the 4 existing controls had all passed their original tests. Tests written by the author of a control mostly check what the author imagined, which is the reason independent review is not optional.

## Attacks run that the platform stopped

Install script with `ignore-scripts` (blocked, with a positive control); lockfile hash replaced (`EINTEGRITY`, exit 1, untouched lockfile installs, exit 0); seeded workflow, migration, manifest and architecture violations (all rejected; see doc 43).

## Open weaknesses (not fixed, stated plainly)

| ID | Weakness | Why open |
|---|---|---|
| O-1 | `main` is unprotected (observed); all pipeline gates are advisory until it is | Owner action pending: `gh auth login`, open the PR, apply protection |
| O-2 | The rewritten workflow has never run on GitHub; `pgcrypto`, `setup-node` and the evidence upload are unproven there (E-F18) | Needs a pull request |
| O-3 | The workflow linter is a text reader, not a YAML parser; it refuses what it cannot read, which is safe but may reject valid files | Accepted; a parser would be a dependency (doc 19) |
| O-4 | Secret and SQL scanners are pattern-based and can be evaded by encoding | Inherent; reviewer attention required |
| O-5 | Expired exceptions are detected only inside release manifests | Recorded in doc 39; needs a scheduled review or tool |
| O-6 | One administrator ships, reviews and watches; no separation of duties | SEC-F06 |
| O-7 | Reproducibility shown on one machine only; evidence artifacts and git history are not tamper-proof | Docs 14, 37 |
| O-8 | Repository is public, so threat models, gap and risk registers are readable by attackers | Owner confirmation requested |
| O-9 | Architecture checker has nothing to check in the product | No modules exist |
| O-10 | Everything about provenance, signing, deployment, rollback and operational health is design only | Nothing to ship |

## Required of an independent reviewer

Re-derive the gate-bypass attempts above on a clean checkout; attack the workflow with a real fork pull request once it exists; review the SQL and token code paths of ADR-030 (experiments E-2 to E-6); verify the claims in doc 43 by re-running them; and judge whether the dispositions in doc 45 are fair. Findings go into this file as numbered amendments.

**Gate 22 result: NOT MET.**
