# Phase 8 forensic repository assessment

Written before any Phase 8 code, by the development agent. Not independently reviewed.

## Repository identity
Branch `phase-8-event-foundation`, created from `phase-7-data-foundation` at `a232964`. Untracked and left alone: `.claude/`, `CLAUDE.md`, `graphify-out/`.
Baseline on this commit (Windows, PostgreSQL 16, Node 24.19.0): typecheck; 133 unit and 15 architecture tests; database suites 47, 38, 51, 88, 32 cases; all pass.

## Architecture found
- One language (TypeScript on Node, type stripping), `pg` without an ORM, PostgreSQL. One registered module, `modules/identity-access`; shared code in `libs/`.
- Tenant context: signed token verified inside the database (`app.current_tenant()`), forced row security, role separation.
- No running application entry point, worker process, container or deployment definition. `modules/identity-access/infrastructure/http-auth.ts` is a `node:http` handler with no server.

## Existing asynchronous and ingestion mechanisms
| Mechanism | State | Evidence |
|---|---|---|
| Outbox, inbox | Approved, not built (ADR-004, P2-D29) | `docs/phase-2/17-adrs.md`; fixture table `app.outbox` in `security/tests/rls/reference_schema.sql` is test-only |
| Event envelope, event catalogue | Proposed, undefined at field level | `docs/phase-2/11-communication-contracts.md` |
| Idempotency records | Built, no caller | `libs/idempotency/sql/001_idempotency_record.sql` |
| Webhooks, queues, workers, schedulers, dead letter, replay | Absent | source search and knowledge graph |
| Correlation identifiers | Absent in code | source search |
| Structured logging, metrics, tracing | Absent | source search |

## Preceding phases
| Phase | State |
|---|---|
| 0, 1, 2 | Approved documents (approval records in each folder) |
| 3 | Documented; standards P3-D30 and P3-D32 are PROPOSED, not approved |
| 4 | Partially implemented (CI gates); no deployment platform |
| 5 | Implemented and tested; independent review pending |
| 6 | Implemented and tested for identity; decision gate on business data open (R9) |
| 7 | Implemented and tested, "conditionally ready"; not merged, no independent review; business definitions proposed, not approved |

`main` contains none of phases 5 to 7.

## Gaps and risks that affect Phase 8
| Id | Finding | Consequence |
|---|---|---|
| F8-01 | **No product base migration.** Roles `mr_owner` and `mr_app` and schema `app` are created only by the test fixture `reference_schema.sql`, which also creates fixture tables | Nothing can be deployed as it stands. Not fixed here: it belongs to Phases 4/5 and needs a decision on a migration runner (Phase 7 R2) |
| F8-02 | No secret store | Webhook secrets need a port; only references may be stored |
| F8-03 | No provider chosen, provider capabilities unverified (P3-D30) | No provider adapter or email intake can be built and verified |
| F8-04 | No conversation, message or customer tables | Ingestion can record receipt only (BC-03 authoritative record of receipt), not conversations |
| F8-05 | No running process | Handlers and relay are libraries with tests; hosting, scaling and alert delivery cannot be verified |
| F8-06 | P1-DEC-05 (fail-open for case work during helpdesk outage) was assigned to Phase 8 for approval | Owner decision; no case work exists yet |
| F8-07 | Consumers named in the approved event catalogue (BC-04, 05, 08) do not exist | The pipeline has no business consumer; tests supply one |

## Graph analysis
The knowledge graph (2375 nodes) pointed to the Phase 2 communication contracts and the Phase 3 webhook and distributed-execution standards; each was read directly. It contains no source-level event component, consistent with the search.

## Recommended scope
In: event envelope and versioned contracts, transactional outbox with per-consumer delivery records, relay with retry, parking and controlled redrive, one generic signed webhook intake, database-enforced tenancy and producer rules, tests.
Out: broker, provider adapters, email, outbound messaging, conversations, identity and access events (no consumer), retention purge, deployment.

## Unknowns
Workload volumes, latency targets, retention periods, data residency for raw payloads, first providers.

## Update after implementation
The findings above describe the starting point. Since closed: F8-01 (base migration and runner), F8-05 (intake and worker processes exist, not deployed). Partly closed: F8-02 (secrets from mounted files, no managed store). Still open: provider choice, conversation and customer tables, business consumers, P1-DEC-05.
