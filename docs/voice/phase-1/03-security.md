# MR-VCE Phase 1: trust boundaries and threats

## Boundaries
1. Provider → platform: signed events only. The payload never names the workspace.
2. Staff → database: signed tenant token, permission checked inside each function.
3. Operator → platform tables: authenticated operator session.
4. Worker → database: counts and sweep only, no numbers readable.

## Threats
| Threat | Mitigation | Left over | Test |
|---|---|---|---|
| Spoofed caller ID | inbound assurance is `none`; nothing can set `verified` | no way to verify a caller (Phase 6) | inbound case |
| Forged or replayed provider event | HMAC, 300 s window, dedupe, sequence | one shared scheme; carrier signatures need adapters | events case |
| Event naming another workspace's call | the call is looked up only in the workspace of the connection whose secret signed the event | the host must pass that connection's secrets: Phase 2's route | connection case |
| Cross-tenant access | forced RLS, definer functions scoped | definer functions not independently reviewed by a person | isolation cases |
| Dialling a chosen number (toll fraud) | only a phone identifier already on the customer | identifiers can be added by staff or connectors; no per-destination spend limit | number case |
| Call after withdrawal | `voice_admit` asks the shared gate | a call already placed is not ended by a later withdrawal | withdrawal case |
| Duplicate call from retries | request key plus claim by version | provider must honour the idempotency key | race cases |
| Money or account change from a call | link refused for refund and account change | an operator can still request one through the normal, approved pipeline | operation case |
| Prompt injection, spoken | nothing AI writes is spoken in this phase | unaddressed until conversation exists; safety rules are English only | none |
| Audio or transcript exposure | none stored | no encryption design for media yet | turn columns case |
| Number in logs or events | events, evidence and logs carry ids | simulator keeps numbers in memory | evidence and event cases |
| Webhook flood | none: there is no route yet | Phase 2 must rate limit | none |

## Secrets
No new secret. A provider's signing secrets are passed to `receive` by the host; where they are kept is Phase 2's work and
must follow the existing secret-file mechanism.

## Recording and consent
Recording cannot be enabled. No jurisdiction rule is implemented or claimed. Calling hours use the workspace's time zone,
not the customer's.
