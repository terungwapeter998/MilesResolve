# MR-VCE Phase 3: telephony architecture

Written, not compiled, not run, never connected to a carrier.

## Parts
- `libs/voice/sql/003_telephony.sql`: every rule (admission, consent, destinations, frequency, routing, lifecycle, reconciliation).
- `modules/voice/domain/telephony.ts`: what a carrier adapter offers, and what happens to an answered call.
- `modules/voice/infrastructure/twilio.ts`: the only code that knows Twilio.
- `modules/voice/infrastructure/calls.ts`: dialling, hanging up, asking, and the webhook.
- `apps/ingest/voice.ts` (public), `apps/worker` (`runVoiceCalls`), console routes `/api/voice/calls`.

A call is a `voice_session` (Phase 1). There is no second call table. Identities stay separate: session id (internal call),
`provider_ref` (carrier call), event ids, conversation, customer, operation, stream reference.

## Trust boundaries
```
carrier --signed webhook--> ingest (role mr_ingress) --definer functions--> database
worker (no person) --HTTPS, workspace credential--> carrier
console (person, voice.operate) --> database only; never the carrier
```
Nothing from a webhook is read into the platform until signature and account match the configuration named in the address.
The workspace comes from that configuration, never from the payload.

## Inbound
```
carrier POST /v1/voice/twilio/<config>/inbound
  signature ok -> the number called is an active resource of this workspace and provider?
  handling available (media address or forwardTo)? else <Reject>, no session
  voice_open_inbound: environment, enablement, direction, provider, capacity -> session or recorded rejection
  answer: <Connect><Stream> | <Dial forwardTo> | <Reject busy|rejected>
```

## Outbound
```
POST /api/voice/calls -> voice_request_call: consent, allowed destination, attempts/day, daily limit, known number,
    admission (entitlement, hours, opt-out, restriction, recovery hold), routing -> session 'created'
worker: voice_claim_dial re-checks all of it -> 'initializing' -> one carrier request
    answer: reference stored | refused: 'failed' | lost: 'unknown', never redialled
carrier POST .../status?ref=<session> -> voice_apply_event (dedup, order, transition table)
```

## Lifecycle
The Phase 1 table applies: created, initializing, ringing, connected, active, interrupted, transferring, terminating, then
completed, failed or cancelled; `unknown` is left only on evidence. Busy, no answer and cancellation are end reasons of
`failed`. Carrier acceptance is `initializing` with a reference; it is not ringing, answered or connected. A completed call
says nothing about whether the customer's problem was solved.

## Routing and failover
Among the workspace's active telephony configurations with an enabled provider that is not down and an active number:
healthy before unknown before degraded, then the longest-held number. Candidates and the choice are stored on the session.
There is one adapter, so there is no failover to another carrier. A dial with a lost answer is never repeated anywhere. An
active call is never moved. Health is set by an operator or maintenance job; nothing measures it automatically.

## Capacity and fairness
Each workspace has a concurrent-call allocation and a daily outbound limit (default 200) set by an operator. There is no
queue for calls: over the allocation, inbound is rejected busy and outbound is refused. Carrier account limits also apply
(Twilio queues call creation above one a second by default); nothing here paces dials beyond one per workspace per round.

## ADR: SIP
Deferred. No customer requirement exists, and carrier-managed PSTN covers inbound and outbound calls. No SIP server is
built. Revisit when a workspace needs its own PBX or trunk; `sip_trunk` already exists as a resource type.

## Media contract for Phase 4
`MediaContract` (domain/telephony.ts): a `wss` address with no query string, audio/x-mulaw, 8000 Hz, one channel,
bidirectional, with the session id sent as a stream parameter. `voice_media` records which stream belonged to which call.
**Nothing serves that address.** The far end must authenticate Twilio's connection (signature on the upgrade request) and
must not trust the session id alone. Leave `MR_VOICE_MEDIA_URL` unset until Phase 4; incoming and outgoing calls are then
passed to the workspace's `forwardTo` number, and refused or not placed if it has none.

## Data kept
Numbers: as Phase 1 (`endpoint`, cleared by retention and erasure). `source_number` is the workspace's own number. Webhook
bodies are not stored, only their hash. No recording, transcript or audio. Caller ID identifies no one.
