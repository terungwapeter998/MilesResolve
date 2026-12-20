# Existing Tenant Identity and Ownership Map

| Field | Value |
|---|---|
| Document ID | P5-D03 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Sources

(a) The approved Phase 2 data ownership register (`docs/phase-2/10-data.md`; its heading says 26 entries, it lists **28**, finding T-F15); (b) the implemented tables in `reference_schema.sql` and migration 001. Classes follow the brief: platform-owned (P), tenant-owned (T), tenant-shared (S), user-owned (U), system-generated (G), externally owned (X), reference data (R), evidence records (E).

## Implemented today

| Table | Class | Owner of rows | Tenant key and constraint | Forced RLS and policy |
|---|---|---|---|---|
| `app.customer` | T | tenant | `(tenant_id, id)` primary key, `(tenant_id, email)` unique | yes |
| `app.support_case` | T | tenant | composite FK `(tenant_id, customer_id)` to customer | yes |
| `app.business_intent` | T | tenant | unique open intent per `(tenant_id, resource, action)` | yes |
| `app.ledger` | E | tenant chain | append-only (no update or delete grant) | yes |
| `app.outbox` | G | tenant | dispatcher reads envelope columns of all tenants by design | yes; plus narrow dispatcher policies |
| `app_private.tenant_keys` | P | platform | key state; owned by `mr_verifier`, not readable by runtime roles | n/a (private schema) |
| **missing** | P | `tenants`, memberships, lifecycle records | none exist (T-F01, T-F05) | n/a |

None of these tables is a product schema; they are the isolation suite's reference schema. No records exist and none belongs to a real tenant.

## Approved ownership register (Phase 2), classified

| Entity | Owning context | Scope per Phase 2 | Class | Notes for Phase 5 |
|---|---|---|---|---|
| Tenants | BC-01 | itself | P | Registry required; lifecycle authority platform |
| Organizations | BC-01 | one or more tenants | P | An organization may hold several tenants; authority across them must be explicit |
| Users | BC-02 | per membership | U / S | Credentials are the identity provider's; membership is ours (ADR-010 deferred) |
| Roles and permissions | BC-02 | catalogue global; assignment per tenant | R + T | Two scopes in one entity: catalogue is reference data, assignment is tenant-owned |
| Customers, customer identifiers | BC-04 | one tenant | T | Erasure through BC-15 |
| Conversations, messages | BC-03 | one tenant | T | |
| Tickets and cases | BC-05 | one tenant | T | |
| Orders, products and external references | BC-12 | one tenant | T / X | Provider is authority for the underlying records |
| Knowledge sources, knowledge documents | BC-06 | one tenant | T | Includes chunks and (when decided, ADR-006) embeddings |
| AI invocations | BC-07 | one tenant | T / G | |
| Recommendations | BC-08 | one tenant | G | |
| Policy definitions, policy versions | BC-09 | tenant **or platform** | T or P | Dual ownership: a row must say which; a policy must never silently move between them |
| Decisions, approvals | BC-09 | one tenant | E | Immutable |
| Workflow instances | BC-10 | one tenant | T | |
| Action requests, external execution attempts | BC-09, BC-11 | one tenant | T / E | |
| Execution evidence | BC-13 | one chain per tenant | E | |
| Audit records | BC-13 | tenant **or platform** chain | E | Platform chain must be invisible to tenant administrators |
| Analytics projections | BC-14 | one tenant | G | Platform aggregates are a separate, non-identifying class (doc 34) |
| Subscriptions, entitlements, usage | BC-01 | one tenant | P / T | Platform-owned records about a tenant |

## Ambiguities needing an explicit owner rule (not guessed)

1. Roles and permissions, policy definitions and audit records each have a platform scope and a tenant scope in one entity; each needs a discriminator and a rule that rows cannot change scope.
2. Organizations spanning several tenants: who may act across them is undecided; nothing in the approved text grants it.
3. Embeddings and vector indexes: tenant ownership depends on ADR-006 (PROPOSED).
4. Object storage ownership depends on ADR-014 (PROPOSED).

## Orphans

No data exists, so no orphan or ambiguous-ownership record can exist. Rule recorded: no migration, import or retry may assign or reassign ownership automatically (Law 11).
