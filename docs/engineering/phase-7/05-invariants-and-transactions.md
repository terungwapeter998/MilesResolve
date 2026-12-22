# Invariants, Aggregates, Transactions and Validation (D12, D13, D15, D18)

Status: DRAFT for owner review. Every invariant below is enforced in the database and has a test. Suites: DI = `run_data_integrity_tests.py`,
ID = `run_identity_tests.py`, TR = `run_tenant_registry_tests.py`, RLS = `run_rls_tests.py` / `run_signed_context_tests.py`.

## 1. Invariant catalogue

| ID | Invariant | Owner | Enforced by | Failure | Suite |
|---|---|---|---|---|---|
| DM-01 | A runtime session reads and writes only its verified, active tenant | BC-01 | forced RLS, signed token | no rows / `28000` | RLS, TR |
| DM-02 | Cross-tenant references cannot exist inside `app` | BC-02 | composite foreign keys | FK error | RLS, DI |
| DM-03 | Tenant moves only along allowed transitions, one version at a time, with a reason | BC-01 | `tenant_guard` | `55000`, `40001` | TR |
| DM-04 | Lifecycle history is written only by the registry and never changed | BC-01 | triggers, grants | `42501`, `55000` | TR, DI |
| DM-05 | Membership follows its state machine; revoked is final; rows are permanent | BC-02 | `membership_guard`, delete and truncate triggers | `55000` | ID, DI |
| DM-06 | Nobody changes access they are not authorized for, including at the moment they lose authority | BC-02 | `membership_authorize`, `role_assignment_authorize`, `lock_authority` | `42501`, `40P01` | ID, DI |
| DM-07 | At most one active assignment of a role per membership | BC-02 | partial unique index | unique error | ID |
| DM-08 | Disabled principal gets no new session and keeps none | BC-02 | `session_requires_active`, `principal_disabled` | `55000` | DI, ID |
| DM-09 | An external subject maps to one principal, permanently | BC-02 | unique, immutability trigger | error | ID |
| DM-10 | A grant has a different approver, bounded duration and operator holder | BC-02 | checks, `privileged_grant_guard` | error | ID |
| DM-11 | A delegation is narrower than its initiator, short and non-sensitive | BC-02 | `delegation_authorize`, checks | `42501` | ID |
| DM-12 | Security events and admin changes are append-only and not forgeable by the runtime | BC-02 | triggers, grants, no TEMPORARY | `55000`, `42501` | ID, DI |
| DM-13 | One tenant, operation and key claims work once; a changed request is a conflict | kernel | primary key, `idempotency_claim` | `conflict` | DI |
| DM-14 | A settled outcome never changes; unknown is never offered as new work | kernel | `idempotency_guard` | `55000` | DI |
| DM-16 | A tenant never loses its last human administrator | BC-02 | deferred constraint triggers, `identity_guard.keep_administrator` | `55000` | DI |
| DM-17 | A disabled principal is never re-enabled | BC-02 | `principal_disabled_is_final` | `55000` | DI, ID |
| DM-15 | Every persisted table has one owner | platform | ownership file check | CI fails | DI |

DM-16 and DM-17 are owner decisions of 2026-12-21. DM-16 does not require a new tenant to have an administrator before its first one is appointed.

Business invariants for customers, conversations, cases, decisions, executions and money are not defined: the entities do not exist and their rules are product decisions.

## 2. Aggregates and transactions

| Aggregate | Members | Consistency boundary | Commits together |
|---|---|---|---|
| Tenant | tenant, lifecycle events | one tenant row (version) | state and its history row |
| Membership | membership, role assignments | actor and target rows | change, security event, admin change |
| Delegation | delegation | one row | delegation and event |
| Principal | principal, external identities | principal row | disable and session revocation |
| Session | session | session row | rotation or replay revocation |
| Privileged grant | grant | one row | one transition |
| Idempotency record | record | primary key | claim, and local effect when there is one |

Rules: no network call inside a transaction; `withTenant` owns BEGIN, COMMIT and ROLLBACK; the identity pool bounds statements at 5 s.
Nothing is atomic across the identity provider or any external system.

## 3. Validation responsibilities

| Layer | Responsible for | Current place |
|---|---|---|
| Transport | shape, types, size, encoding | `http-auth.ts` |
| Application | use-case preconditions, coordination | `sign-in-service.ts`, `tenant-selection.ts` |
| Domain | state and rule evaluation | `modules/identity-access/domain` |
| Database | structure, uniqueness, references, transitions, authorization | the migrations; final authority |

Errors: `42501` authorization, `28000` token or tenant, `55000` forbidden state change, `23xxx` constraint, `40001`/`40P01` conflict.
Database messages must not be returned to clients; the HTTP layer answers fixed errors. No business API exists yet, so no stable error contract for consumers has been defined.
No data is repaired automatically; migration 004 stops on bad history and leaves it for a person.
