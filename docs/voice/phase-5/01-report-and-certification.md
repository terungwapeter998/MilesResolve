# MR-VCE Phase 5: voice agent governance and simulation (2027-01-02)

## Decision: FAIL (not certified)
Nothing has been compiled or run (testing is held until Phase 13) and there was no independent review. There is also no
conversation engine, so nothing evaluates what an agent would say.

## Readiness, from the repository
| Item | Finding |
|---|---|
| Versioned, approved, rollback-able releases | VERIFIED in code: configuration platform (Phase 23). Reused, not rebuilt |
| Approval by someone who did not write it | VERIFIED in code: Phase 16 grant and deployment guard |
| Existing agent runtime | `ai.agent` is a platform-defined text reply agent with operator-managed versions. Different subject; untouched |
| Phases 1 to 4 | written; Phases 2 to 5 never run |
| Conversation engine, agent tools | MISSING (Phase 6) |
| NestJS, FastAPI, Redis named in the mandate | not in this repository; it is followed as it is |
| Reasoning model registry check for agents | MISSING: the model is recorded, not verified |

## Design
A voice agent is a configuration of kind `voice_agent`. Its id is stable; each version is frozen and hashed at submission.

| Mandate state | Here |
|---|---|
| Draft, validating | draft; validate and submit |
| Testing | deployed to testing; simulation run |
| Pending approval, approved | staging plus an authorization request; the grant |
| Published, rolled back, suspended | production deployment, rollback, suspend |
| Failed | latest simulation did not pass |
| Retired | suspended; there is no separate state |

- **Gate (database):** staging and production need the latest simulation of that exact hash and current suite to have
  passed; knowledge documents must be published for customers. Production also needs every language qualified and both
  speech providers enabled. Rollback re-checks dependencies, not the simulation.
- **Capabilities:** a fixed list with minimum identity, confirmation and human-approval needs that can only be raised.
  Anything undeclared is denied. "Allow" means may propose; policy and authorization still decide. **No runtime calls a
  capability yet**, so the decision is exercised only in simulation.
- **Runtime:** the voice setting `agent` names the agent. A call pins its version when audio starts. Suspension is checked
  before every reply and every 5 seconds. An unavailable agent means no audio conversation.
- **Simulation:** offline only. Fake telephone and speech services drive the real turn-taking code; it imports no adapter,
  database or network, so it cannot reach production. Built-in cases per language: disclosure first, interruption,
  unsupported language, stray turn, loss of transcription, loss of speech; plus capability safety. Agents add their own.

## Scenario format
`{"id":"refund_needs_a_person","language":"en","steps":[{"type":"say","text":"I want my money back"},{"type":"request",
"capability":"propose_refund","identity":2,"confirmed":true,"expect":"escalate"}]}`. Step types: `say`, `interrupt`,
`ask_language`, `request`, `fail` (`stt` or `tts`).

## Not built
Provider-sandbox and live-call simulation modes; synthetic customer profiles (scripted steps only); audio fixtures, noise,
accents, dialects, code-switching and overlap beyond one interruption; network faults; quality metrics (word error rate,
intelligibility); human review records beyond language qualification and approval; a dedicated editor, permission view or
knowledge picker (the agent is edited as JSON); prompt-injection testing against a model; load tests; per-tenant
simulation limits. Knowledge associations are checked at promotion, but no retrieval reads them yet.

## Open risks
| ID | Severity | Risk |
|---|---|---|
| P5-R1 | Critical | Nothing compiled or run |
| P5-R2 | High | A passing suite says nothing about answers, accuracy or safety of speech from a model |
| P5-R3 | High | Results are computed by the application and recorded by it: a compromised console process could record a pass |
| P5-R4 | Medium | A document withdrawn after publication is not noticed until the next promotion |
| P5-R5 | Medium | Simulation runs inside the console request and its transaction |
| P5-R6 | Medium | No language is qualified, so no agent can be published to production |

## Contracts for Phase 6
`app.voice_media_agent(config, session)` (pinned release, or absent when suspended), `decideCapability`, the
`Conversation` and `Talk` ports, `runScenario` with a real conversation plugged in, and the compiled agent's
`instructions`, `knowledge` and `escalateWhen`.
