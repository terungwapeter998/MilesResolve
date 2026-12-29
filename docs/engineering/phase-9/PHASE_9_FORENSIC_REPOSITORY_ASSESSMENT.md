# Phase 9 forensic assessment

Status: written by the development agent for this phase; not independently reviewed. Written before any Phase 9 code.

## Baseline
Branch `phase-9-customer-identity` from `phase-8-event-foundation` at `e4ec71e`, clean apart from untracked `.claude/`, `CLAUDE.md`, `graphify-out/`.
Modular monolith: `modules/identity-access`, `modules/interaction`; kernel `libs/`; processes `apps/ingest`, `apps/worker`; PostgreSQL 16, no ORM; TypeScript on Node 24.

## Preceding phases
| Phase | Classification | Note |
|---|---|---|
| 0 to 3 | DOCUMENTED_ONLY | governance, invariants, architecture, threat model; several standards still PROPOSED |
| 4 | PARTIALLY_IMPLEMENTED | CI defined; not run for phases 5 to 8 |
| 5 tenancy | VERIFIED_IMPLEMENTED (local tests) | forced row security, signed tenant token |
| 6 authorization | VERIFIED_IMPLEMENTED (local tests) | `app.decide` / `app.require`, second factor; no business permissions yet |
| 7 persistence | VERIFIED_IMPLEMENTED (local tests) | rules for business tables in phase-7 `06-persistence-contracts.md` |
| 8 events | VERIFIED_IMPLEMENTED (local tests) | outbox, delivery, intake; containers never built |
Phases 5 to 8 are unmerged and unreviewed.

## Customer inventory
| Representation | Where | Finding |
|---|---|---|
| `app.customer(id, email)`, ticket, ledger | `security/tests/rls/reference_schema.sql` | test fixture for isolation tests; not product data, not in `db/manifest.txt` |
| Customer, conversation, case definitions | phase-7 document 10, phase-2 documents 09 and 10 | design only |
| Platform principals, memberships | `identity.*`, `app.membership` | staff and services, a different context; must not be reused for customers |
| Inbound receipts | `app.inbound_receipt` (BC-03) | only carrier of customer information today: an opaque body no runtime role can read |

No customer table, search index, cache, CRM adapter, AI integration or analytics exists. No duplicates to reconcile; no data to migrate. Graphify (2,678 nodes) showed the same: the customer nodes are documents and test fixtures.

## Data flow today
Provider → signed intake → receipt body (retention, erasure) → `interaction.received` (references only) → no consumer.

## Gaps this phase must close
No business permissions (phase-7 rule 6); the event roles give the application no publish right; no way to learn who sent a message without reading the body; test fixture already uses the name `app.customer` (the fixture table must be renamed in tests or the product table named differently).

## Boundaries
In scope: BC-04 data, rules, permissions, resolution, review, merge and reversal, facts, context, events, erasure. Out: real provider or CRM adapters, HTTP administration interface, AI, probabilistic matching, orders and tickets (they do not exist).

## Unknown
Which providers come first; retention periods for customer data; whether business customers (organisations) are a launch need.
