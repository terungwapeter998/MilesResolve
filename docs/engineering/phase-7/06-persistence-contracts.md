# Persistence, Idempotency and Future-Phase Contracts (D20, D21)

Status: DRAFT for owner review. Section 2 is implemented; the rest is PROPOSED.

## 1. Rules for every new business table (binding once accepted)

1. Schema `app`; `tenant_id uuid not null`; primary key `(tenant_id, id)`; every unique index and foreign key includes `tenant_id`.
2. `ENABLE` and `FORCE ROW LEVEL SECURITY` with the single policy `tenant_id = app.current_tenant()`.
3. `tenant_id`, `id` and creation time immutable by trigger and by column grants.
4. Status only through a transition trigger or function; no generic update of state.
5. No `ON DELETE CASCADE`; history never deleted or truncated.
6. **A decision gate before the first row of real data (Phase 6 risk R9):** a write policy or trigger calling `app.require(<permission>)`, with the permission added by migration. A tenant token alone must not be enough to change business data.
7. Foreign keys are validated by a role that bypasses row security (see D-F08).
8. An owner entry in `architecture/data-ownership.json`, and the data dictionary regenerated.

## 2. Idempotency (implemented)

Scope: tenant, operation (`noun.verb`), key (8 to 128 characters). Fingerprint: SHA-256 hex of the request's canonical form, computed by the caller;
the canonical form is the caller's contract and must include every field that changes the effect.

| `outcome` | Caller does |
|---|---|
| `claimed` | the work |
| `in_progress` | nothing; answer "in progress" |
| `succeeded` | return `result_ref` |
| `failed` | report the failure; a new attempt needs a new key |
| `unknown` | reconcile with the other system; never repeat the call |
| `conflict` | reject: same key, different request |

Local effect: claim, work and complete in one transaction. External effect: commit the claim, call outside any transaction, then complete.
A claim left `in_progress` by a crash is not retried automatically; an operator or reconciler marks it `unknown`.
Limits: no expiry (R5); any member session of the tenant can read the tenant's records, so `result_ref` must not be sensitive.

## 3. External references (PROPOSED, Phase 22)

Not built: there is no internal object to point at, so a foreign key could not be enforced.

`app.external_reference(tenant_id, source_system, source_account, object_type, external_id, <typed internal reference>, sync_state, observed_at)`,
unique on `(tenant_id, source_system, source_account, object_type, external_id)`. External identifiers are never primary keys and never assumed unique across tenants or accounts.

## 4. Events and outbox (PROPOSED, Phase 8)

Update: the outbox and delivery are now built; see `../phase-8/PHASE_8_OUTBOX_INBOX_AND_IDEMPOTENCY_DESIGN.md`. The candidate events below still have no consumer and are not published.

When the first consumer exists: an outbox row in the same transaction as the change, with `tenant_id`, event id, type, schema version, aggregate id and version, and references rather than content. Consumers must tolerate duplicates and reorder; exactly-once is not claimed. The dispatcher reads envelopes only, as the reference fixture's `dispatcher_read` policy illustrates.

| Candidate event | Owner | Trigger |
|---|---|---|
| `tenant.state_changed` | BC-01 | lifecycle transition |
| `access.granted`, `access.revoked` | BC-02 | role, membership, delegation, grant change |

## 5. Workflow, execution and evidence (PROPOSED, Phases 17 and 19)

Requested action, authorization, execution attempt, provider acknowledgement, verified outcome and evidence are six records with six owners; never one status column.
Workflow state references business entities and is not a second source of their state. `app.security_event` is to be absorbed by the BC-13 ledger; it has no hash chain and is not evidence in that sense.
