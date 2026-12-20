# Tenant Lifecycle State Machine

| Field | Value |
|---|---|
| Document ID | P5-D22 |
| Version | 0.1 |
| Status | PROPOSED |
| Approval status | Not approved |
| Owner | Project Owner |
| Authoring responsibility | AI engineering agent (Claude), for independent review and owner approval |
| Created | 2026-12-20 |

## States and transitions (implemented)

| State | Meaning | Tenant context | Entered from |
|---|---|---|---|
| `provisioning` | Row exists; not operational | rejected | creation; `provisioning_failed` (retry) |
| `provisioning_failed` | Provisioning did not finish | rejected | `provisioning` |
| `active` | Operational | **accepted** | `provisioning`, `suspended` |
| `suspended` | Access withdrawn, data kept | rejected | `active` |
| `terminating` | Service ended, retention and export pending | rejected | `active`, `suspended` |
| `terminated` | Final | rejected | `terminating`, `provisioning_failed` |

The brief's candidate states `PENDING_ACTIVATION`, `SUSPENSION_PENDING`, `REACTIVATION_PENDING`, `EXPORT_PENDING`, `DELETION_PENDING` and `DELETED` are **not implemented**: there is no process behind them yet, and a state without a process would be a flag, not a state machine. Physical deletion is not an operation at all (no delete path exists).

Permitted transitions are exactly the nine rows of `platform.tenant_transition`; anything else (including staying in the same state) is refused.

## Authority and evidence

Each transition carries: tenant, from and to state, new version, a non-blank reason, and the database user who made it, written in the same transaction by a trigger. The version increases by exactly one. A caller names the version it saw (`transition_tenant(id, to, reason, expected_version)`); if another change got there first the call fails with `tenant: unknown or stale version`, so two operators cannot both succeed from the same starting point (tested with two concurrent sessions: one wins, one fails, three events recorded). Provisioning is idempotent (doc 10). The actor recorded is the database user; a named human or service identity needs Phase 6 identity.

## What suspension does (and does not) do

- **Takes effect on the next statement** after the suspending transaction commits, for the same unexpired token (test: statement accepted, suspend, same token refused, reactivate, same token accepted). The check runs inside `app.current_tenant()` for every row-security evaluation, including inserts, so a suspended tenant cannot write.
- Verified only for the default isolation level, `READ COMMITTED`. A `REPEATABLE READ` or `SERIALIZABLE` transaction keeps its snapshot and could still see `active`; this was **not tested** and the application must not use those levels for tenant work until it is.
- A statement already running when the suspension commits is expected to finish (INFERRED from how PostgreSQL evaluates statements; not tested).
- **Not covered by this increment:** in-flight consequential operations, workers, scheduled jobs, sessions, webhooks and integration credentials. None of those components exist; each must re-check tenant state before acting (Phase 5 sections 11.5 and 14), and that rule is recorded here as a requirement, not as built behaviour.

## Known consequences to decide later

1. `terminating` tenants have no tenant context, so a tenant-scoped export cannot run through the normal path. Export needs a separate, narrowly scoped, audited platform route (doc 15 and 25, not written). Until then termination is not usable end to end.
2. Reactivation re-opens access immediately; it does not review revoked credentials or memberships (revoked memberships stay revoked, which is enforced).
3. A superuser can still bypass every trigger (for example `TRUNCATE`); the model relies on that privilege staying out of runtime, as documented for row security.
4. Activation prerequisites beyond registry integrity (an initial administrator, readiness checks) depend on identity and are not enforced.
