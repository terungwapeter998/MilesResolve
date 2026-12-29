# Tenant Isolation Architecture Decision

| Field | Value |
|---|---|
| Document ID | P5-D02 |
| Version | 0.1 |
| Status | APPROVED by the Project Owner, 2026-12-20 (see Approval) |
| Approval status | Approved: confirmation of ADR-003 plus the tenant registry additions. Independent review pending (Gate 18) |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## Decision proposed

**Confirm approved ADR-003: Model A, shared database and shared tables, forced row-level security, a non-owner application role, and `tenant_id` in every key**, extended by ADR-030 (signed, database-verified tenant context) and by a **tenant registry with lifecycle state enforced in the database** (T-F01, T-F02). This is not a change to an approved decision; it adds the registry ADR-003 presupposes ("foreign keys cross schemas only to tenant identity"). ADR-003's text "a missing setting returns nothing rather than everything" is superseded at the database layer by ADR-030, where a missing token raises an error (T-F17). Status: PROPOSED until the owner approves the additions.

## Evidence used, and its limits

The comparison below is analytic. **No workload, scale or performance measurement was made** for any model, so no claim about speed, cost or maximum tenants is made. The only measured facts are: the shared-table model with forced RLS and a non-owner role passes 47 isolation cases and 38 signed-context cases on PostgreSQL 16.6, and the documented hazards (superuser, owner, definer, view, session-level `SET`) are demonstrated rather than assumed away.

## Comparison

| Criterion | A: shared schema, forced RLS | B: schema per tenant | C: database per tenant | D: hybrid (A, with a path to C) |
|---|---|---|---|---|
| Isolation strength | Row-level, enforced below application code; superuser and `BYPASSRLS` still bypass; a policy mistake affects all tenants | Search-path and grant based; one mistake can still cross schemas; not stronger than A by itself | Strongest resource and credential separation | A now, C for a tenant that needs it |
| Scalability | No object growth per tenant; tenant count not bounded by the design; index and RLS cost per row unmeasured (ADR-030 E-3) | Catalogue size and migration fan-out grow with tenant count; practical limits exist and are unmeasured here | Connection limits and fleet management grow with tenant count | A until evidence says otherwise |
| Operations | One migration pipeline; one backup; per-tenant export needs filtered extraction | N migrations or fan-out; backup and restore per schema is awkward | N databases to patch, migrate, back up, monitor | A, plus relocation procedure when needed |
| Blast radius of a bad migration or policy | All tenants | All tenants (shared database) or fan-out partial failure | One tenant | As A until a tenant moves |
| Noisy neighbour | Shared; needs per-tenant quotas (section 36 standard) | Shared | Isolated | Quotas now |
| Residency | A single region (ADR-027); `data_region` attribute recorded | Same | Natural per-database placement | Attribute now, placement later |
| Developer complexity | One schema; every table needs `tenant_id` and a policy (enforced by the catalogue check) | Search-path discipline in every connection | Connection routing | Low now |
| Migration to another model | Tenant relocation to its own database is stated in ADR-003 and not built | Hard | n/a | Same as A |

## Why not B or C now

B adds migration fan-out and catalogue growth without a demonstrated isolation gain, and a shared database keeps a shared failure domain anyway. C is justified by evidence this project does not have: a tenant with a contractual or regulatory demand, a measured noisy-neighbour problem, or a residency requirement outside the single region. No such requirement is recorded. No commercial tier or dedicated-infrastructure promise is made here.

## Mandatory controls (all already approved or specified)

Forced RLS on every tenant table; a non-owner, non-bypass application role; `tenant_id` in every primary key, unique index and foreign key; a catalogue check that fails any tenant table without the policy (run on the migrated schema, T-F07); signed per-transaction context with transaction-local `set_config` only (ADR-030); fail closed on missing or invalid context; a tenant registry whose state the database enforces (new, proposed in doc 10 and 22).

## Limitations remaining

Superusers and `BYPASSRLS` roles bypass the model, so those privileges must stay out of every runtime path (catalogue-checked). Module boundaries inside the process are not a database boundary (Phase 2 doc 10). A defective policy affects every tenant at once. Cross-tenant operator access has no implemented, audited path (T-F14).

## Evidence that would justify evolving the model

A measured per-row verification or RLS cost that breaks a latency budget (run ADR-030 E-3 first); a measured noisy-neighbour failure that quotas cannot contain; a signed contractual requirement for dedicated storage; a residency requirement beyond one region. Each would require its own ADR and the owner's approval.

## Approval

On 2026-12-20 the Project Owner replied "go ahead with the tenant registry and commit it. and i approve your proposal" to the proposal that this document confirms ADR-003 and adds a tenant registry with lifecycle state enforced in the database, a minimal membership table, rejection of unknown and non-active tenants in `app.current_tenant()`, the catalogue check on the migrated schema, and a CI search for tenant-count ceilings. This is recorded as approval of exactly that scope. It does not approve anything not named there (organizations, rename or relocation, export and termination operations, quotas, identity), and it is not an independent review. Items beyond that scope remain PROPOSED.
