# Authoritative Tenant Domain Model

| Field | Value |
|---|---|
| Document ID | P5-D10 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

Implemented by `libs/tenant-context/sql/002_tenant_registry.sql` and verified by `security/tests/rls/run_tenant_registry_tests.py` (51 cases). Scope is the minimum the approved increment needed; everything else in the brief's candidate list is **deferred** and named at the end.

## Entities implemented

| Entity | Table | Class | Authority | Notes |
|---|---|---|---|---|
| Tenant | `platform.tenant` | platform-owned | platform role `mr_platform` through two functions | Not row-secured: runtime roles have no privilege on the schema |
| Lifecycle record | `platform.tenant_lifecycle_event` | evidence | written only by the lifecycle trigger | Append-only; update and delete are refused even for a superuser |
| Allowed transitions | `platform.tenant_transition` | reference | migration only | The platform role cannot edit it |
| Membership | `app.membership` | tenant-owned | the tenant, under a verified token | Forced row security; same predicate as every tenant table |

## Tenant identity

| Attribute | Rule | Enforced by |
|---|---|---|
| `id` | Random version-4 UUID from `gen_random_uuid()`; immutable; never derived from a name, slug or domain | default value; immutability trigger (also for a superuser) |
| `idempotency_key` | Required, 8 to 128 characters, unique; ties a provisioning request to one tenant | unique constraint; `provision_tenant` |
| `display_name` | Required, not blank; **immutable in this increment** (rename is deferred) | check; trigger |
| `jurisdiction` | Required ISO-3166 style two capital letters (for example `NG`); immutable | check; trigger |
| `data_region` | Required, lower-case label (for example `ng-lagos-1`); immutable (relocation deferred) | check; trigger |
| `state`, `lifecycle_version` | See doc 22 | trigger |
| `created_at`, `activated_at` | Set by the database; activation time is set once, on first activation | default; trigger |

There is **no default jurisdiction in the database**. Owner decision D-3 makes Nigeria (NDPA 2023) the baseline; the provisioning caller states it, so a forgotten argument cannot silently pick a jurisdiction. Identifier choice: random UUIDs avoid revealing creation order and need no coordination; the cost is index locality on large registries, which is **not measured** (finding T-F12 treated as decided by this increment, reversible for new tenants only because ids are immutable).

## Invariants enforced in the database

1. A tenant exists before anything can refer to it: `app.membership.tenant_id` has a foreign key to the registry (test: insert for an unknown tenant fails).
2. A request for an unregistered tenant is rejected at the context boundary (`tenant rejected: unknown`), after the signature check so unsigned callers learn nothing about which tenants exist.
3. Only `active` tenants have a context (doc 22).
4. A tenant row is never deleted and its identity attributes never change. Termination is a state.
5. A membership belongs to one tenant, has one principal, is unique per `(tenant, principal)`, always starts `invited`, moves only through the allowed set, and `revoked` is final. One principal may hold memberships in several tenants; each tenant sees only its own rows.
6. Every table in the `app` schema must reference the registry from `tenant_id`; the five reference tables are the only exceptions (test fixes the list, so a new table without the foreign key fails).

## Deliberately deferred (not implemented, not claimed)

Tenant rename and relocation; organization entity and its relation to several tenants (ownership ambiguity 2 in doc 03); roles and permissions; invitation delivery and acceptance; the first administrator's membership (needs identity, Phase 6); per-tenant configuration and retention overrides (owner defaults D-4 are not yet stored); tenant domains; service and integration identities; export and termination operations (doc 22 notes the context problem); quotas.
