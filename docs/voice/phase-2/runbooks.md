# MR-VCE Phase 2: operational runbooks

Nothing here has been exercised. No provider adapter exists until Phase 3.

Where to look: operator `voice-problems` and `voice`; the worker log (`voice.provisioning_attempt`,
`voice.provisioning_failed`); a workspace's own screen data at `/api/voice/operations`.

## failed provisioning
1. `voice-problems`: note the `failure` code.
2. `voice_not_enabled`, `voice_suspended`, `not_in_plan`: a platform or plan decision. Do not work around it.
3. `no_adapter`: no adapter exists for that provider. `no_credential`, `credential_missing`: the named secret file is absent
   under `MR_VOICE_SECRETS_DIR/<workspace>/`.
4. Fix the cause; the workspace asks again with a new request key.

## invalid credentials
The configuration is suspended if it was active. Put the new secret in a new file, save the configuration with its name (a
new version), check it, activate it. Remove the old file afterwards. Other workspaces and providers are unaffected.

## provider configuration suspension
A workspace administrator suspends or revokes their own configuration. To stop one workspace's voice entirely:
`voice-enable <tenant> suspend <max> <reason>`.

## resource mismatch
A resource is `unavailable`: the provider no longer holds it. Find out why at the provider (released, ported, unpaid). If it
is back, ask for validation and activate it. If not, revoke it. Nothing is recreated automatically.

## stuck operation
`requested` or `running` with no progress. Check the worker is running and no recovery hold is in place. A `running` one
whose worker died is taken up again when its lease ends (two minutes).

## reconciliation
`reconciliation_required` means the provider may or may not have acted. **Do not create anything by hand first.** Search the
provider for the operation id (it was the idempotency key). Then: `reconcile` to make the platform look again, or `abandon`
to close it. If something exists that the platform does not know of, remove it at the provider and record why.

## tenant voice suspension
By the workspace: environment state `suspended`, with a reason. By the platform: `voice-enable <tenant> suspend`. Calls
already connected are not ended (no telephony yet).

## emergency provider disablement
`voice-provider <code> ... suspended <capabilities.json> <reason>`: new calls, configurations and activations using it are
refused. Existing records are kept.

## recovery after worker interruption
Start the worker. Expired leases are claimed again; an attempt that had sent a create looks for it before anything else.
