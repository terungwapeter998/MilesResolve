# Security Verification and Adversarial Test Results

| Field | Value |
|---|---|
| Document ID | P3-D35 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |
| Last modified | 2026-12-20 |
| Change history | 0.1 (2026-12-20): initial Phase 3 issue |

**Scope of execution:** one suite, against a reference schema. Nothing else was executed because nothing else exists. **This is not a penetration test and not verification of a product.**

## Run

- Command: `python security/tests/rls/run_rls_tests.py`
- Environment: Windows 11, Python 3.12.10, PostgreSQL 16.6 (throwaway local cluster, trust authentication on 127.0.0.1, removed afterwards)
- Date: 2026-12-20, about 20:43 UTC. Duration about 37 seconds. Exit status 0.
- Result: 47 cases (34 tests, 13 hazards), 0 failed. Output retained in the run log of the session, not in the repository.

## Tests that must hold (34)

Missing, ended and malformed context return nothing or error; A cannot read, update, delete, insert for, move rows into, or reference B; same value in two tenants does not collide; context does not survive commit or rollback; savepoint rollback restores context; prepared statements follow context; COPY respects policy; application role cannot truncate, disable policy, assume owner or bypass with `row_security=off`; ledger cannot be updated or deleted; dispatcher reads envelopes only; one open intent per resource and action; `security_invoker` view respects policy; 8 catalogue checks.

## Hazards reproduced (13), proving exposure the design must guard

Application role can choose any tenant; session-level SET leaks; superuser reads all; owner bypasses without FORCE; disabled policy leaks (negative control); view, materialized view and definer function bypass policy; unique index oracle; foreign key crossing tenants; and three catalogue checks proven to fire (stray table, permissive policy, owner membership).

## Not executed

| Check | Reason |
|---|---|
| Authentication, authorization, API, worker, event, workflow, AI, integration tests | No implementation |
| Connection-pool test with a real pooler | None selected; only session reuse simulated |
| Secret scan of history | Run: 0 findings of 183 blobs (pattern based) |
| Dependency, container, infrastructure scans | No dependencies, images or infrastructure; Docker not running |
| Static analysis | No code beyond test tools |
| CI execution | Not pushed |
| Penetration test | Not performed; no system exists |
| Independent review | Not performed |

## Limits

Tests run as superuser-created roles on one machine and one PostgreSQL version. They show the pattern works; they do not show a product uses it.
