# MR-VCE Phase 6: repository readiness

Assessed by reading code. Nothing was run. The reading was done before the engine was written; this document was written
after it, which is not the order the mandate asked for.

VERIFIED here means "seen in the code", not "seen working".

| # | Item | Status | What is there |
|---|---|---|---|
| 1 | Published agent configuration resolvable at run time | VERIFIED in code | `app.voice_media_agent` pins a version to the session (Phase 5) |
| 2 | Tenant identity on a live call | VERIFIED in code | derived from the provider configuration; `app.voice_media_session` |
| 3 | Speech events correlatable | PARTIALLY | session and turn number; the speech provider's own turn id is not stored |
| 4 | Phase 4 interfaces | VERIFIED in code | `Conversation` and `Talk` ports in `modules/voice/domain/turns.ts` |
| 5 | Model gateway usable during a call | MISSING, now added | the gateway only runs queued tasks about a stored message. `014_live_turns` admits live requests under the same register, switches, policy and spend limits |
| 6 | Knowledge retrieval with isolation | PARTIALLY, now added | `search()` needs a signed-in person. `knowledge 005` searches only the documents the release names |
| 7 | Customer identity on a call | MISSING | caller ID is not identity. No customer record is read. Phase 7 |
| 8 | Customer context access | BLOCKED by 7 | |
| 9 | Agent permissions enforceable | VERIFIED in code | `decideCapability`, default deny |
| 10 | Contract for consequential proposals | PARTIALLY | a capability request is decided and recorded; there is nowhere to hand a proposal to (Phase 8) |
| 11 | Escalation destination | PARTIALLY | one forwarding number a workspace; no queue, no context passed to the person |
| 12 | Durable conversation state | MISSING, now added | `voice 006`: state and provenance, no words |
| 13 | Email continuity | UNKNOWN | nothing links a call to an email thread, and no verified identity to link by |
| 14 | Frontend for agents and conversations | PARTIALLY | agents have a JSON editor; conversations have two read routes and no page |

## Differences from the mandate's stated architecture

The repository is TypeScript on Node with `node:http` and PostgreSQL. It has no NestJS, Python, FastAPI, React or Redis.
The repository was followed.

## Stop conditions

Items 7 and 8 meet the mandate's condition "customer-context access cannot be authorised". The part of Phase 6 that needs
it (personalised context) was not built. The rest does not depend on it and was.
