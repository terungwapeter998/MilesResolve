# MR-VCE Phase 1: architecture

Describes what is in the code. Where something is only a contract, it says so.

## 1. System context
```
 caller ── carrier (none chosen) ──► [signed provider events]  ──► voice functions on the ingress role
 staff ──► console (settings) ─────► configuration platform    ──► voice_policy (production deployment)
 operator ──► operator CLI ────────► platform.voice_*  (enable, providers, language qualification)
 worker ──► sweep, announce, metrics
                         │
   PostgreSQL: tenancy · authorisation · customer · consent · operation pipeline · ledger · commercial
```

## 2. Deployment
Part of the MilesResolve release: one migration, one module, no new process, port or dependency. A media and session
process belongs to Phases 3 and 4 and does not exist.

Not wired in Phase 1: no HTTP route receives provider events, and no host calls `placeCall`. The functions, their roles and
the module calls exist and are tested with a simulator; Phase 2 adds the routes.

## 3. Modules and dependency direction
One module, `modules/voice`. The mandate's eight logical modules map to it as follows.

| Logical module | Where | Depth in Phase 1 |
|---|---|---|
| Communications | `domain/providers.ts`, `infrastructure/simulator.ts` | contracts, routing, simulator |
| Session management | `domain/session.ts`, `app.voice_session` | implemented |
| Speech intelligence | speech ports in `domain/providers.ts` | interfaces only |
| Conversation | `app.voice_turn`, `voice_language_decision`, link to `app.conversation` | turn metadata only |
| Campaigns | `app.voice_campaign` | identity and status only |
| Handover | `app.voice_handover` | request, accept, complete, fail |
| Evidence | ledger producers `voice.*` | implemented |
| Quality and analytics | gauge `mr_voice_sessions`, meter `voice_sessions`, `voice.dial_failed` log | minimal |

Dependencies: `voice → interaction` (signature verification) and `voice → libs/events`. Other authorities are reached
through SQL functions or a function the host passes in (`submitOperation`). Nothing depends on voice except hosts.
`domain/` is pure. The architecture checker and the SQL ownership gate enforce this.

## 4. Authority ownership
| Concern | Authority | Voice's part |
|---|---|---|
| Tenant | `platform.tenant`, signed token | inbound: derived from the connection, never the payload |
| Staff permission | `app.require` | `voice.read`, `voice.operate` |
| Enablement, capacity share, suspension | `platform.voice_tenant` (operator) | new |
| Settings | configuration platform | kind `voice_policy`, two-person publication |
| Customer identity | customer module | referenced; a number proves nothing |
| Withdrawal, restriction | `app.contact_preference`, `app.processing_restriction` | channel `voice` added to the first |
| Business actions | `app.operation` | correlation only; money and account changes refused |
| Evidence | ledger | producers |
| Metering | commercial | meter `voice_sessions` |

## 5. Data ownership and lifecycle
All tables are owned by `voice` (`architecture/data-ownership.json`), carry `tenant_id` or are platform registries, and are
written only by functions.

| Table | Classification | Removal |
|---|---|---|
| `voice_session` | personal (number) | number nulled after `retentionDays` (unless the customer is on hold) and on customer erasure; record kept |
| `voice_turn`, `voice_language_decision`, `voice_handover`, `voice_operation`, `voice_provider_event` | personal, no words | kept with the session |
| `voice_campaign`, `voice_tenant` | confidential | kept |
| `voice_provider`, `voice_language`, `voice_transition` | internal | kept; language history is append-only by use |

No audio, transcript or message text is stored. Recording is constrained to `off`.

## 6. Tenant isolation and persistence
Forced row security on every workspace table; `mr_app` may only select, with `voice.read`. Writes are `SECURITY DEFINER`
functions that scope by `app.current_tenant()` or, for ingress, by the connection or the provider's own call reference.
`mr_maintenance` sees only tenant, direction and state. Provider references are unique across the platform.

## 7. State machine
```
created → initializing → ringing → connected → active ⇄ interrupted
active/interrupted → transferring → completed | active
connected…transferring → terminating → completed | failed
initializing…terminating → unknown → active | completed | failed
```
Terminal: completed, failed, cancelled. The table is `platform.voice_transition`; a test compares it with the module.
Authority: staff (`voice_move`, with the version seen: start, stop and reconcile only), verified provider events, the sweep (only to `unknown` or, for a
call never started, `cancelled`). A call's state says nothing about any operation.

## 8. Events
Envelope: the platform's `app.event`. Type `voice.session_changed` v1 carries session id, direction and state.
The worker publishes it from the `announced < state_version` marker, which is the outbox; states passed through between two
runs are in the ledger, not in events. Delivery is at least once. There is no consumer yet.
Incoming provider events: signature and age checked in the module, deduplicated by (provider, event id), ordered by the
provider's sequence; late or impossible ones are stored as `stale`.

## 9. Providers
`Telephony` port with a simulator. Speech ports are declared and unimplemented. Failures are normalised; an unknown effect
is never retried or failed over. `route` ranks by health, latency, cost, and states why each candidate was excluded; no
host calls it yet. Health is set through `platform.voice_set_health`; nothing probes it yet. No vendor API has been read
or called.

## 10. Multilingual
`platform.voice_language` records judgements per language, locale, provider, model and facet. A language is offerable only
when speech to text, text to speech, conversation and safety are each `qualified`. `qualified` requires written evidence.
Nothing is qualified: the registry ships empty. The decision rules are in `domain/language.ts`: explicit request, profile,
confirmed, tenant record, speech identification, behaviour, history, default; disagreement is asked about; an unqualified
requested language goes to a person. Gathering evidence from customer records is Phase 5's work.

## 11. Observability
Correlation id on each session, carried to events and evidence. One gauge by direction and state; one log code for a failed
dial. No distributed tracing, latency histograms or per-provider metrics: there is no live path to measure.
No service-level objective is set; setup time, event lag and unknown-outcome rate need measuring first.

## 12. Reliability and capacity
A workspace's concurrent calls are limited by its operator-set share, checked under a lock. Unknown calls do not hold a
slot after four hours. No platform-wide admission, queue or backpressure exists yet. No Redis. A recovery hold stops outbound calls.

## 13. Testing
`modules/voice/test`, `modules/configuration/test/voice-settings.test.ts`, `security/tests/rls/run_voice_tests.py`
(a CI step). The provider is a simulator; no test can reach a carrier.

## 14. Release
Forward-only migration, off by default. Roll back behaviour with `voice-enable <tenant> off`.
