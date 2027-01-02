# MR-VCE Phase 3 runbooks

## setting up a carrier
1. Use a separate Twilio subaccount for each workspace.
2. Put `{"accountSid":"AC...","authToken":"...","apiKeySid":"SK...","apiKeySecret":"..."}` in
   `secrets/voice/<workspace id>/voice.twilio.<name>`.
3. `voice-provider twilio telephony twilio@1 <regions> enabled <capabilities.json> <reason>`; `voice-enable`; `voice-daily-limit`.
4. In the console: save and check the configuration, register the number (E.164), validate, activate, activate the environment.
5. In Twilio's console set the number's Voice webhook to `<public>/v1/voice/twilio/<config id>/inbound` (POST) and its status
   callback to `.../status` (POST). Restrict Twilio geographic permissions to the countries you call.
6. Publish voice settings with `allowedPrefixes` (nothing is dialled without it) and `forwardTo`.
7. Record each country's legal clearance with `voice-country` (see `../legal/00-review-guide.md`); see them with
   `voice-countries`.

## carrier outage
`voice-provider twilio ... suspended` stops new calls. Calls already up end at the carrier; their reports may arrive late.
There is no second carrier to move to.

## credential revoked or rotated
Put the new secret in place and keep the old as `<name>.previous` until webhooks verify with the new one, then remove it.
If leaked, revoke at Twilio first, then suspend the configuration.

## webhooks failing
Check `MR_VOICE_PUBLIC_URL` is exactly what Twilio was given (scheme, host, port, path), then the auth token. 503s mean the
database refused or was unreachable.

## stuck or unknown call
The worker asks the carrier about calls that have gone quiet. For a call with no carrier reference, look in Twilio's call
log by number and time, then reconcile it in the console (completed or failed) saying how you know. Do not call again first.

## wrong number routing
Suspend the number's resource; incoming calls to it are rejected. Check which configuration the number's webhook names.

## tenant suspension
`voice-enable <workspace> suspend 0 <reason>`: new calls are refused and the worker hangs up those in progress.

## toll fraud
Suspend the workspace (above), set `voice-daily-limit <workspace> 0`, revoke the Twilio credential, keep the records, review
`allowedPrefixes` and Twilio's geographic permissions before restoring.

## reconciliation backlog
Check the worker is running and `voice.tend_failed` codes. `authentication` means the credential; anything else is retried.
