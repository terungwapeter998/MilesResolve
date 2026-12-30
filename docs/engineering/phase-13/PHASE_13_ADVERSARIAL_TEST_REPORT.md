# Phase 13 — Adversarial test report

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

**No result is reported: the campaign has not been executed.**

Written: 104 scenarios. Each test name states the hypothesis; assertions state the expected safe state and that nothing
prohibited happened.

| Group | Where | Count |
|---|---|---|
| Hostile plans | adversarial.test.ts | 32 |
| Definitions and purpose | same | 6 |
| Hostile tool output and replies | same | 12 |
| Authority | same | 8 |
| Failure, cancellation, catalogue, lifecycle | same | 18 |
| Database: tenancy, permissions, switches, fences, handoff, approval, recovery | agent_check.mjs | 28 |

Against the brief's list, not covered because the capability does not exist: approval replay, substitution and race; Phase
15/16/18 bypass; recursive delegation; worker leases. Severity and remediation are recorded when results exist.
