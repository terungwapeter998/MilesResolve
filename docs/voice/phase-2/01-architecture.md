# MR-VCE Phase 2: provisioning architecture

Built on [Phase 1](../phase-1/02-architecture.md), which is **not certified**. Nothing in Phase 2 has been run.

## Reused, not rebuilt
Tenant and permissions (existing; new `voice.manage`, second factor required); plan limits (commercial, entitlement
`voice_resources`); operator enablement, suspension and call share (Phase 1); settings and their versions (configuration
platform); secrets (`fileSecrets`, names in the database); background work (the worker, with leases as other dispatchers do;
no second workflow engine); events, ledger, metrics, alerts.

## Records
`voice_environment` (one a workspace) · `voice_provider_config` (credential **name**, versioned) · `voice_resource`
(type, ownership, reference) · `voice_provisioning` and `voice_provisioning_step` (durable operations).

## Lifecycles (`platform.voice_lifecycle`)
```
environment  provisioning → ready → active ⇄ suspended → deprovisioning → deprovisioned → provisioning
                         ↘ failed → provisioning
resource     requested → registered → validated → active ⇄ suspended ;  unavailable → validated ;  any → revoked
provider     draft → valid → active ⇄ suspended ;  new credential → draft ;  any → revoked
operation    requested → running → succeeded | failed | requested (later) | reconciliation_required
             reconciliation_required → requested | failed
```
"Degraded" is provider health, not an environment state. "Created externally" and "registered" are one state: a reference is
known and not yet verified.

Activation needs: plan and platform allow it; an active telephony configuration; an active number, trunk or connection;
published settings with a direction on. A call is refused unless the environment is active, and records the settings version.

## A provisioning attempt
```
claim (lease) → record "about to create", commit → provider, outside any transaction → inspect → voice_finish(attempt number)
```
A worker that lost its lease cannot report. A lost answer is retried by **looking** for the operation's key; if nothing is
found the operation stops for a person. External release happens only for resources this platform created.

## Credentials and trust
```
console (person) ──► voice_* functions ──► records (credential name only)
worker (no person) ─► claim / step / finish ─► adapter(secret, for this call only) ─► provider
```
The name must begin with the workspace's id and provider, so no workspace can point at another's secret. People cannot
report provider results: those functions refuse a token with a person. No route returns the name.

## Entitlement and admission
`commercial.effective('voice_resources')`: a hard limit of nought means voice is not in the plan; the limit bounds active and
suspended resources. No subscription means not limited, as elsewhere. `voice_admission` lists every reason a call could not
start; `voice_admit` remains what decides.

## API
Under `/api/voice/`: `environment` (+ `provision`, `state`, `deprovision`), `admission`, `providers` (+ `check`, `state`),
`resources` (+ `validate`, `revoke`, `state`), `operations` (+ `reconcile`, `abandon`, `cancel`). Errors: 400 malformed,
403 permission or second factor, 404 unknown, 409 state, limit or stale version. Request keys are kept for ever.
Operator: `voice-allocate`, `voice-problems`.

## Events and evidence
`voice.environment_changed`, `voice.provisioning_changed`; ledger producers `voice.environment`, `voice.provider_config`,
`voice.resource`, `voice.provisioning` (references and names hashed).
