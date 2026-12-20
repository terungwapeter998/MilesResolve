# Software Supply-Chain Threat Model

| Field | Value |
|---|---|
| Document ID | P4-D24 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Attacker access, path and treatment for each scenario required by the brief. "Control" lists what exists now; "Test" says whether it has been exercised.

| # | Scenario | Control now | Gap | Detection and recovery | Test |
|---|---|---|---|---|---|
| 1 | Compromised dependency | 3 exact packages, lockfile integrity, `npm audit` | Registry trusted; no provenance | Audit, lockfile diff, revert | Clean install and audit run |
| 2 | Malicious package update | Exact pins, `npm ci`, no ranges | Manual review of diffs | Reproducibility script and suites after update | Not simulated |
| 3 | Dependency confusion | Public registry only, scoped names | No private packages exist | Review of `resolved` URLs | Not simulated |
| 4 | Typosquatting | Few packages; naming check in review | Human check only | Review | Not simulated |
| 5 | Compromised CI action | SHA pins, linter WF-01 | Pinned SHA could be malicious from the start | Pin diff review | Linter fails a tag (tested) |
| 6 | Malicious build script | Reviewed repo; `ignore-scripts`; PRs have no secrets | A malicious PR can run code in CI with read-only token | Branch protection and review (pending) | Not simulated |
| 7 | Compromised runner | Hosted ephemeral runners; nothing secret to steal | Provenance not implemented | n/a | Not testable here |
| 8 | Artifact replacement | SHA-256 in manifest; validator checks files | No signature; no registry | Digest mismatch RM-08 (tested) | Tampered file rejected (tested) |
| 9 | Unauthorized release publication | No release workflow exists | Tag restriction not applied | Tag ruleset (owner action) | Not testable |
| 10 | Secret exfiltration through CI | No secrets in CI; WF-08, WF-05, WF-06, WF-07 | None while no secrets exist | Rotate on exposure | Linter rules tested with seeded cases |
| 11 | Compromised deployment credential | No deployment credential exists | Design needed with first target | n/a | n/a |
| 12 | Malicious container base image | No containers | Needs digest pinning and scanning with ADR-015 | n/a | n/a |
| 13 | Compromised developer account | Unsigned commits, no branch protection | High: can push to `main` today | Protection, signing, second reviewer | Observed `protected: false` |

Highest current exposure: scenarios 13 and 6, both closed mainly by applying branch protection. Residual risk is recorded in 45 and the Phase 3 risk register (SR-04, SR-11).
