# MR-VCE Phase 3: report and certification

## Decision: FAIL (not certified)
The mandate requires real inbound and outbound calls verified through a carrier, and tests. Neither happened: the code has
not been compiled, no test has been run (testing is held until Phase 13), no carrier account or number was used, no call was
placed, and no independent audit was done. Nothing here is evidence that it works.

## Written
Inbound and outbound calling, signed webhooks, routing record, consent, destination, frequency, daily and concurrency
limits, hang-up, reconciliation, media handoff contract, alerts, runbooks, unit tests (`modules/voice/test/telephony.test.ts`,
never run). No database cases were added for migration 003. Migration 003 takes `voice_open_outbound` away from the
application role, so `placeCall` (used only by the Phase 1 suite, with the simulator) now works only where that suite grants
it back to itself.

## Verification report
Commands run: none. Passed, failed, skipped: none. Sandbox results: none. Live carrier results: none. Regression: not run.

## Twilio capability and limitation register
From Twilio's documentation and validator source, read on 2027-01-02.

| Item | State |
|---|---|
| Dial, fetch, hang up, number lookup, signed webhooks | written |
| Buying or releasing numbers | not supported by this adapter, on purpose |
| Idempotency on call creation | none found in the documentation: lost answers stay `unknown` |
| Replay protection | Twilio signs no timestamp; replays are caught as repeat reports of the same state |
| Signature key | the account auth token (HMAC-SHA1). Twilio recommends a separate shared key for production: not done |
| Rate | about 1 call creation a second by default, queued above that |
| Media | mu-law 8 kHz mono over `wss`; no server exists here |
| SIP, recording, SMS | not used |
| Countries, regulation, caller ID rules, pricing, data residency | not assessed: depends on the target countries |
| Telnyx or another carrier | not built; no failover |

## Open risks
| ID | Severity | Risk | Needed |
|---|---|---|---|
| P3-R1 | Critical | Nothing compiled or run | Phase 13 |
| P3-R2 | High | The public intake process holds carrier auth tokens | shared signing keys, or verification in a separate service |
| P3-R3 | High | Migration 003 and new public endpoint have no security review | review before release |
| P3-R4 | High | Calls are limited to 54 African countries, by the country's clock, once cleared (`docs/voice/legal/`). No country is cleared, most calling rules are unresearched, and no registry is checked | legal review; registry checks |
| P3-R5 | High | No disclosure is spoken to the person called, and a forwarded outbound call reaches a number, not a named agent | legal wording and agent routing |
| P3-R6 | Medium | Forwarding to one number only; no queue, no overflow | Phase 4 onward |
| P3-R7 | Medium | Provider health is set by hand | measure it |
| P3-R8 | Medium | Call metrics are counts and states; no setup latency or tracing across the webhook | add before load |
| P3-R9 | Medium | Rejected calls are recorded but shown nowhere in the console | console view |
| P3-R10 | Medium | `voice_rejection` and `voice_media` are not removed by retention (no personal data) | retention rule |
| P3-R11 | Medium | The console has routes but no screens for calls | UI |

Phase 1 and 2 remain uncertified; their open items still apply.

## Phase 4 readiness
Available but unverified: session identity and lifecycle, webhook ingestion, hang-up, media contract and stream records.
Not ready until real calls have been made with this code.
