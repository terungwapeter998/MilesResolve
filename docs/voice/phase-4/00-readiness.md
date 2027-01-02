# Phase 4 readiness check (2027-01-02, from the repository, before coding)

| Item | Class | Finding |
|---|---|---|
| Media handoff contract | PARTIALLY VERIFIED | `MediaContract` and `<Connect><Stream>` exist; nothing served the address; never run |
| Call, session, stream identifiers | VERIFIED in code | `voice_session.id`, `provider_ref`, `voice_media.stream_ref`; unrun |
| Tenant isolation | VERIFIED in code | workspace comes from the provider configuration; forced RLS; unrun |
| Credentials | VERIFIED in code | per-workspace secret files; the database holds names only |
| Media-to-call authorisation | MISSING | nothing authenticated a stream: built here |
| Provider capabilities | PARTIALLY VERIFIED | documentation read; no account, no test |
| Architecture named in the mandate | CONFLICT | NestJS, Python/FastAPI, React, Redis are not what the repository is: TypeScript on `node:http`, PostgreSQL, no Redis. The repository is followed |
| Customer language preference | VERIFIED | `app.customer_fact` attribute `preferred_language`; reused |
| Language decision rules | VERIFIED | `domain/language.ts` (Phase 1); reused |
| Conversation orchestrator | MISSING | Phase 6. A port is defined; only an evaluation responder exists |
| Consent for recording | not needed | nothing is recorded |
| Voice tests ever run on Phases 2 to 3 | MISSING | testing is held until Phase 13 |

Stop conditions: none forces a halt. The media contract is usable on paper and unproven in fact, which caps certification.
Reused: session lifecycle, consent and restriction records, provider configuration, secrets, language decision, telemetry.
Extended: `voice_media`, stream handling, speech ports. New: media gateway process, audio processing, speech adapters.
