# MR-VCE Phase 2: implementation report, risks and Phase 3 entry

## Certification: not certified
Nothing in Phase 2 has been compiled, run, tested or independently audited: the owner stopped testing until Phase 13 on
2027-01-02. The mandate's gates and its independent review are therefore not passed, and Phase 1 under it is not certified
either.

## Built
`libs/voice/sql/002_provisioning.sql`; `modules/voice` provisioning domain, worker and requests;
`apps/console/voice-routes.ts`; worker loop, metrics and alerts; operator `voice-allocate`, `voice-problems`; two event
contracts; `MR_VOICE_SECRETS_DIR`; runbooks; tests written (not run) in `modules/voice/test/provisioning.test.ts` and
`security/tests/rls/voice_check.mjs`.

## Not built
| Item | Why, or where |
|---|---|
| Any real provider adapter; platform provider accounts | Phase 3; without an adapter, operations that need one fail |
| Validating a platform-allocated number (no workspace credential) | needs a platform credential: Phase 3 |
| Console screens | the mandate asked for backend capability |
| Per-region and per-provider plan restrictions, per-tenant language approval | not in the commercial or configuration model yet |
| Notifying an administrator of a refused credential beyond the event and alert | notification is Phase 3 or later |
| Rate limits specific to voice routes | the console's existing limits apply |
| Failure-injection and concurrency tests beyond those listed | Phase 13 |

## Risks
| Id | Severity | Risk | Owner | Resolve by |
|---|---|---|---|---|
| P2-R1 | high | Unrun code, including a replaced commercial function (`current_count`) that billing uses | engineering | Phase 13, before release |
| P2-R2 | high | Migration annotations need a real security review | owner | before release |
| P2-R3 | high | Phase 1 audit fixes are unverified | engineering | Phase 13 |
| P2-R4 | medium | Existing deployments with voice enabled need an environment before calls work | engineering | none enabled today |
| P2-R5 | medium | A workspace may register a reference it does not own; only the provider check with its own credential limits this | engineering | Phase 3 |
| P2-R6 | medium | Data dictionary not regenerated for the new tables | engineering | Phase 13 |

## Phase 3 entry
The contracts exist to build on: environment, resource and provider records, credential names, durable operations with
idempotency and reconciliation, admission, audit and metrics. Whether they work is unknown until run. Phase 3 needs: a
telephony provider chosen (decision D2), an adapter implementing `ResourceProvider` and `Telephony`, a signed webhook route,
and secrets for a sandbox account.
