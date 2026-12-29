# Traceability

Status: written by the development agent for this phase; not independently reviewed. EC = `events_check.mjs`, ET = `run_event_tests.py`, U = unit tests.

| Requirement | Decision | Implementation | Migration | Test | Limitation |
|---|---|---|---|---|---|
| MRS-INT-001 durable before acknowledge | ADR-P8-02 | `modules/interaction` | interaction 001 | EC 202, failed publish, restart | one generic source |
| MRS-INT-003 inbound deduplication | ADR-P8-02 | `ingest.ts` | interaction 001 | EC duplicates, ten copies | stable id needed |
| INV-001 tenant isolation | ADR-003 | policies, roles | both | ET, EC | no independent review |
| ADR-004 outbox and inbox | ADR-P8-02 | `libs/events` | events 001 | EC atomicity, once | no external transport |
| P08-W02 versioned contracts | ADR-011 | `contracts.ts`, `lock.json` | events 001 | U contracts | one type |
| P08-W06 retry and dead letter | retry policy | `relay.ts`, `retry.ts` | events 001 | EC poison, crash | no deadline |
| P08-W07 ordering | ADR-P8-02 | `events.claim` | events 001 | EC ordered | opt-in |
| P08-W08 replay | retry policy | `resolve_parked` | events 001 | EC redrive, ET guards | parked only |
| P08-W09 tenant-aware processing | ADR-P8-02 | `relay.ts` | events 001 | EC fairness, suspension, backlog limit | backlog limit at intake only (`MR_MAX_PENDING_PER_TENANT`, default 100,000, answers 429; re-counted every five seconds per process, so it can be overshot) |
| P08-W10 provenance, correlation | envelope | receipt and event columns | both | EC first case | no tracing |
| WP8.2 email path | ADR-P8-02 | `ingest.ts` (`message/rfc822`) | interaction 001 | EC email | forwarder not connected |
| Retention, erasure, hold | retention assessment | `retention.ts`, SQL | interaction 001 | EC retention | 90 days unapproved |
| Operator authentication | retry policy | `authenticate_operator` | events 001 | EC redrive, retention | SQL only |
| Deployability (F8-01) | | `libs/foundation`, `db/`, `tools/db` | foundation 001 | ET empty database, provisioning | containers unbuilt |
| Running processes, limits, metrics | | `apps/`, `limiter.ts` | | EC processes, `apps/test` | not deployed |
| Publication authority | | `accept_event` | events 001 | ET "does not publish" | |
| Signature verification | P3-D30 (proposed) | `webhook.ts` | | U webhook, EC forged | no provider verified |

## Changed files
| Path | Purpose | Owner |
|---|---|---|
| `libs/events/{sql,src,contracts,test}` | outbox, delivery, contracts | platform kernel |
| `libs/interaction/sql`, `modules/interaction` | webhook intake | BC-03 |
| `security/tests/rls/{run_event_tests.py,events_check.mjs,measure_events.*}` | verification | |
| `security/tests/rls/schema_files.py` | other suites now load the Phase 8 migrations | |
| `security/tests/rls/run_identity_tests.py`, `run_data_integrity_tests.py` | **allow-lists extended** by the five named Phase 8 cross-tenant policies; new schema in the ownership check | |
| `security/tests/rls/data_dictionary.py`, `docs/engineering/phase-7/03-data-dictionary.md` | include `events` | |
| `libs/foundation/sql`, `db/manifest.txt`, `tools/db` | base migration, runner, provisioning | platform kernel |
| `apps/{ingest,worker,shared,test}` | the two processes | platform kernel |
| `deploy/`, `.gitignore` | containers, alerts, secrets excluded | |
| `tsconfig.json` | type-check `apps` | |
| `architecture/module-map.json`, `data-ownership.json` | module and table owners | |
| `package.json` | unit tests cover all of `libs/` | |
| `.github/workflows/security.yml` | event suite | |
