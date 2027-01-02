# MR-VCE Phase 4: real-time media and speech

## Decision: FAIL (not certified)
Nothing has been compiled or run (testing is held until Phase 13). No audio has passed through it, no provider has been
called, no latency, load, resilience or language evaluation exists, and there was no independent review. Every capability
below is **written**, not demonstrated.

## Architecture
```
carrier <--WSS mu-law 8 kHz--> apps/media (gateway) <--WSS PCM 24 kHz--> speech provider
                 |  infrastructure/media.ts, twilio-stream.ts      openai-speech.ts
                 |  domain/turns.ts (turns, interruption, language), audio.ts
                 +--> database (role mr_ingress, functions in 004_media.sql): stream, turns, decisions, counts
```
A stream is accepted only with: an unexpired token bound to configuration and session, the configuration's own account,
a session with that carrier call that is still open, no other live stream, no processing restriction, speech configured.
Carrier's signature on the WebSocket upgrade is **not checked**: its exact form is not documented; confirm on a real call.

## What was written
| Capability | State |
|---|---|
| Gateway, framing, sequence and gap handling, bounded messages and buffers | written |
| Codecs | mu-law both ways; 8/24 kHz conversion (linear up, filtered down). No A-law, Opus or packet-loss repair |
| STT and TTS ports; OpenAI adapters | written; no other provider, so **no failover** |
| Partial and final text | distinguished; with the default `gpt-transcribe` partials arrive after a pause, not during speech |
| Full duplex, voice activity, barge-in, stale-audio suppression | written; thresholds untuned; no echo cancellation |
| Language | customer preference, workspace default, two-turn switching, explicit request; only qualified languages |
| Telemetry | stages `stt_final`, `tts_first_audio`, `interruption`, `playback_cleared`; counts per stream. No tracing |
| Conversation | a port only. The evaluation responder repeats one configured phrase |

Not measured: ingress and egress delay, jitter, signal-to-noise, provider usage and cost. Not built: provider health from
measurements, per-tenant stream accounting beyond the call allocation, stream reconnection by the carrier.

## Provider capabilities (from documentation read 2027-01-02, untested)
| | |
|---|---|
| Twilio streams | mu-law 8 kHz mono; `mark` and `clear`; one bidirectional stream a call |
| OpenAI transcription | PCM 24 kHz; `gpt-transcribe` reports languages, no confidence or timestamps used |
| OpenAI synthesis | the speech endpoint's models end 2027-01-06, so a Realtime conversational model reads the text; **it may not read it exactly**. OpenAI requires telling listeners the voice is AI |
| Retention and training | not stated on the pages read: **check OpenAI's and Twilio's data controls before any real call** |

## Languages
None is qualified, so by design no call uses live audio: calls are passed to `forwardTo`.

| Language | STT | TTS | Disclosure text | Qualification |
|---|---|---|---|---|
| en, fr, pt, ar | provider claims | provider claims | draft | none |
| pcm (Nigerian Pidgin), yo, ha, ig | not verified | not verified | none | none |
| es, de, zh, sw, am, af | not verified | not verified | none | none |

A language without disclosure text is never spoken. Qualifying one needs `voice-qualify` for speech_to_text,
text_to_speech, conversation and safety, each with evidence from a fluent human evaluator. Dialects, accents,
code-switching and vocabulary are unassessed. Locale-level qualification exists in the registry but decisions use the
language code only.

## Operating
Off unless all of these exist: `--profile media`, `MR_VOICE_MEDIA_URL=wss://<intake host>/v1/voice/media`, `voice-provider`
for `openai-stt` (speech_to_text) and `openai-tts` (text_to_speech), their active configurations and key files for the
workspace, a qualified language, and `MR_VOICE_MEDIA_PROMPT`. To stop: remove `MR_VOICE_MEDIA_URL`. Unauthorised
connections: check the token secret and who can reach the endpoint. Speech failures: suspend the provider.

## Open risks
| ID | Severity | Risk |
|---|---|---|
| P4-R1 | Critical | Nothing compiled or run |
| P4-R2 | High | Synthesis may paraphrase or obey text it was asked to read; not verified against the input |
| P4-R3 | High | The media process is internet-facing and holds carrier tokens and speech keys |
| P4-R4 | High | Audio leaves for a provider; transfer, retention and consent wording not reviewed |
| P4-R5 | High | No echo cancellation: the platform's own voice returning could interrupt it |
| P4-R6 | Medium | No failover; one reconnection for transcription, losing audio said meanwhile |
| P4-R7 | Medium | A qualified language without `forwardTo` and a failing speech service leaves the caller cut off |
| P4-R8 | Medium | Admission to live audio is decided per call; it does not see the media process's remaining capacity |
| P4-R9 | High | A connection takes a capacity place for up to 5 s before it is authenticated: a flood of connections can shut out real calls. Limit by source address at the proxy |

## Phase 5 readiness
The ports (`SpeechToText`, `TextToSpeech`, `Conversation`, `Line`) let calls be simulated with stand-ins, as the unit tests
do. Not ready to govern agents on: nothing has run.
