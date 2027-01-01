# Phase 23: forensic repository assessment

## What the repository is
A Node 24 / TypeScript modular monolith on PostgreSQL 16. `apps/` hosts (console, ingest, worker, operator tools),
`modules/` bounded contexts reached only through `api/index.ts`, `libs/` shared code and ordered SQL (`db/manifest.txt`).
Invariants are enforced by database triggers and row security; TypeScript asks, the database decides.

## Existing configuration capability before Phase 23
| Thing configured | Owner | Versioned | Independent approval |
|---|---|---|---|
| Decision policies | Phase 15 | yes | yes |
| Operation and send rules | policy | yes | no |
| Authorization rules | Phase 16 | yes | no |
| Workflow definitions | Phase 17 | yes | optional draft release |
| Queues, SLA, calendars, templates | Phase 20 | change log | no |
| Connector installations and mappings | Phase 22 | mappings | mappings |

No visual authoring, promotion, semantic diff or publication approval existed.

## Defects found (Phases 17 to 22 had never been compiled or applied)
- 9 TypeScript errors and 4 architecture violations.
- `libs/ledger/sql/001_evidence_ledger.sql` could not apply: a class name shorter than its own constraint, and an
  unparenthesised `CASE` inside `IF`.
- `libs/support/sql/001_support.sql` could not apply: the owner role lacked `REFERENCES` on three tables and created
  triggers on a table it does not own.
- The Paystack manifest was invalid and the permission parity test ignored four migrations.
All repaired. Still open: `tools/architecture/test/ai-gateway.test.mjs` fails because `apps/eval-admin/cli.ts`
builds a model provider; widening that control is the owner's decision.

## Languages present
TypeScript, SQL, browser JavaScript, Python (tests and CI). No Go or Rust source.

## Risks
Large uncommitted body of Phase 19 to 23 work; no independent review; earlier phases' reports predate execution.
