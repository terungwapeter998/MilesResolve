# Phase 15 — Implementation inventory

## Files

New: `modules/policy/domain/{document,evaluate}.ts`, `modules/policy/infrastructure/decisions.ts`,
`modules/policy/config/*.policy.json` (9), `libs/policy/sql/{003_decision_policy,004_decision_operations}.sql`,
`apps/console/public/policy-views.js`, `modules/evaluation/config/seed-policy-combined.dataset.json`,
`libs/evaluation/sql/004_policy_decision_capability.sql`, `apps/console/decision-routes.ts`,
`apps/shared/decision-facts.ts`, `modules/evaluation/config/seed-policy.dataset.json`, this folder.

Changed: policy `api/index.ts`; console `api.ts`; operator `cli.ts`; worker `main.ts`; eval-admin `adapters.ts`, `cli.ts`;
evaluation `case.ts`, `store.ts`; identity `permissions.ts` and parity test; `db/manifest.txt`;
`security/tests/rls/schema_files.py`; `architecture/data-ownership.json`; `deploy/alerts.yml`, `deploy/README.md`;
console `public/index.html`; `libs/retention/src/purge.ts`.

## Work packages

Role for every package: the implementer (one AI engineer). Tests, evidence and approval for every package: **none**.
Status "written" means code or text exists and is unverified.

| WP | Depends on | Design reference | Implementation | Acceptance | Status | Defects |
| --- | --- | --- | --- | --- | --- | --- |
| 01 assessment | — | forensic assessment | — | baseline verified | partial: not executed | R-01 |
| 02 upstream | 01 | dependency verification | — | evidence-backed | partial | R-01 |
| 03 architecture | 01 | ADR, boundaries | — | reviewed | written | |
| 04 technology | 03 | language record | — | justified | written | |
| 05 domain model | 03 | evaluation architecture | document.ts | typed concepts | written | |
| 06 authority | 05 | precedence model | evaluate.ts | defined | written | |
| 07 facts | 05 | fact contracts | evaluate.ts, decisions.ts | provenance enforced | written | R-05 |
| 08 schema | 05 | data model | document.ts | validated | written | |
| 09 engine | 07, 08 | evaluation architecture | evaluate.ts | deterministic | written | |
| 10 validation | 08 | threat model | document.ts | unsafe refused | written | |
| 11 lifecycle | 08 | governance | 003 | enforced | written | R-03 |
| 12 versioning | 11 | data model | 003 | immutable | written | |
| 13 publication | 11 | governance | 003 | controlled, rollback | written | R-09 |
| 14 outcomes | 09 | precedence model | evaluate.ts | machine readable | written | |
| 15 explanation | 09 | decision intelligence | evaluate.ts | reconstructable | written | |
| 16 composition | 09 | decision intelligence | decisions.ts | governed | written | |
| 17 simulation | 09 | decision intelligence | decisions.ts | isolated | written | |
| 18 historical | 12 | decision intelligence | decisions.ts | correct version | written | |
| 19 isolation | 11 | isolation assessment | 003 | enforced | written | |
| 20 persistence | 11 | data model | 003, 004 | constraints, migrations | written, never applied | R-01 |
| 21 contracts | 16 | API contracts | routes, api/index | versioned interfaces | written; unversioned | |
| 22 concurrency | 20 | data model | 003, decisions.ts | defined | written | |
| 23 security | 19 | threat model | 003 | zero trust | written | R-02 |
| 24 privacy | 20 | privacy assessment | 003 | controlled | partial | R-04 |
| 25 Phase 14 | 09 | integration report | adapters, 004 | integrated | written | |
| 26 unit tests | 09 | test strategy | — | evidence | **not done** (instruction) | R-01 |
| 27 property, mutation | 26 | test strategy | — | evidence | **not done** | R-01 |
| 28 adversarial | 23 | adversarial catalogue | — | evidence | **not done** | R-01 |
| 29 performance | 20 | performance report | — | baseline | **not done** | R-07 |
| 30 observability | 16 | observability | worker, alerts | visibility | partial | R-08 |
| 31 failure | 20 | failure report | — | tested | **not done** | R-01 |
| 32 documentation | all | this folder, deploy guide | docs | maintainable | written | |
| 33 architecture review | 03 | independent assessment | — | independent | **not done** | R-01 |
| 34 security review | 23 | security report | — | independent | **not done** | R-01 |
| 35 certification | all | certification report | — | evidence-backed | BLOCKED | |
