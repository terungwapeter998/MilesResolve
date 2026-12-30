# Phase 13 — Test strategy

> Written 2026-12-30 from the code. The Phase 13 database, worker and console code has **not been run**. "Enforced" below means
> the code is written to enforce it, not that a test has shown it.

| Kind | File | Ran |
|---|---|---|
| Runtime unit tests | `modules/agent-runtime/test/agent.test.ts` | An earlier version passed (11 cases); changed since |
| Runtime attack scenarios | `adversarial.test.ts` (76) | No |
| Database, worker and console behaviour | `security/tests/rls/agent_check.mjs` (28) | No |
| Module boundary | `check:arch` | Passed before the governance changes |

Order when testing starts: type check, unit, architecture, migration linter, `run_agent_tests.py`, then all other database
suites, data dictionary, CI checkers, secret scan.

Missing: property-based tests, load tests, fault injection beyond the cases listed, contract tests for the console routes,
browser tests.
