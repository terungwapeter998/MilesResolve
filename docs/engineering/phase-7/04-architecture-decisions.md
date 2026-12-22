# Architecture and Technology Decisions (D09, D10, D14, D16)

Status: DRAFT for owner review.

## ADR-P7-01 Keep PostgreSQL

**Need:** foreign keys across tenants' own rows, check and unique constraints, multi-row transactions, row locks, row security.
**Decision:** retain. The isolation design (ADR-003, ADR-030) depends on it and every defect in this phase was fixable inside it.
**Rejected:** a second store for idempotency or events (would split one transaction); another relational engine (no requirement it meets that PostgreSQL does not).
**Cost:** one database is a shared failure domain (accepted in Phase 2, P2-RISK). Replication, backup, restore and partitioning are not designed or tested.

## ADR-P7-02 Language and persistence technology

| Question | Answer |
|---|---|
| Existing languages | TypeScript (application), SQL and PL/pgSQL (rules), Python standard library (database tests and CI tools) |
| Framework, ORM, query layer | none, none, `pg` with constant parameterised statements |
| Migration framework | none: ordered SQL files checked by `tools/migrations/check_migrations.py` |
| Workload | UNKNOWN. No users, tenants or traffic figures exist |
| Limitations found | no applied-migration record; row-locking and ordering rules are easy to get wrong outside SQL |
| Alternatives | ORM (Prisma, Drizzle, TypeORM); migration tool (node-pg-migrate, Flyway) |
| Security, integrity | an ORM would not add a constraint and tends to hide locks, role switching and RLS context; the defects found here were in database rules an ORM does not see |
| Performance, operations | no measured query problem an ORM addresses; each tool adds supply-chain and upgrade cost |
| Decision | retain everything; add no dependency |
| Migration implications | none |
| Still needed | a migration runner with an applied-version table before any deployment (risk register R2) |

## ADR-P7-03 Concurrency control (D14)

| Situation | Mechanism | On conflict |
|---|---|---|
| Actor's authority while changing access | `FOR SHARE` on the actor's membership and role rows | wait then refuse, or deadlock victim `40P01` |
| Target membership while assigning a role | `FOR SHARE` | wait then refuse |
| Session creation against principal disable | `FOR SHARE` on the principal | wait then refuse |
| Refresh rotation | `FOR UPDATE` (Phase 6) | `replay` ends the session |
| Tenant transition | expected version number | `40001`, re-read and decide again |
| One active role, one link, one claim | unique index and `ON CONFLICT` | constraint error or current outcome |

Isolation level: READ COMMITTED. The fixes depend on each statement seeing the latest committed row. Phase 6 already records that REPEATABLE READ keeps
a revoked role working to the end of a transaction. SERIALIZABLE was rejected: it would fix D-F01 but needs retry handling on every transaction,
with no workload evidence.

Retry: after `40P01` or `40001` the whole transaction may be run **once** more; authorization is evaluated again, so a revoked actor is refused.
Never retry any other error. When the outcome of a commit is unknown, read the state (or the idempotency record) before doing anything.
No application code performs these administrative changes yet, so no retry loop was written.

Not covered (see risks R3, R4): revoking an operator's grant or disabling the acting principal does not wait for a change already in flight,
because `mr_app` cannot lock those rows.

## ADR-P7-04 Money, numbers, time and units (D16)

No column of these kinds exists except instants and counters, so this is a contract for later phases, not implemented behaviour.

- Money: `bigint` minor units plus `currency char(3)` (ISO 4217) in the same row, checked together. The currency's exponent comes from a table, never an assumed 2. Never `float`, `real`, `double precision`, or a JavaScript `number` for arithmetic. Rates and FX use `numeric(p,s)` with rounding mode named by the rule that uses them.
- Quantities and measurements: `numeric` with a unit column; store source unit and value when converting.
- Model scores: `numeric(5,4)` checked 0 to 1. A score never sets a business state.
- Instants: `timestamptz`, database clock. Calendar dates: `date`. Local business time: `time` or `timestamp` plus an IANA zone name column.
- Current practice (VERIFIED): all instants are `timestamptz`; the database, not the client, sets them for grants, roles and lifecycle events.

## ADR-P7-05 Identifiers

Retain `gen_random_uuid()` (UUIDv4). Time-ordered identifiers would help index locality only at volumes nobody has measured; PostgreSQL 16 has no built-in UUIDv7. Revisit with data.

## ADR-P7-06 No outbox yet

A transactional outbox is required when a change must reliably produce an event. No event consumer exists, so a table now would fill and never drain. Contract in `06-persistence-contracts.md`.
