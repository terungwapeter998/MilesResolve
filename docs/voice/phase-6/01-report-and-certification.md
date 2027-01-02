# MR-VCE Phase 6: report and certification

## Decision: FAIL (not certified)

Nothing in this phase has been compiled, type-checked or run. Migrations have not been applied. Testing is held until
Phase 13 on the owner's instruction. Customer context, which the mandate requires, is not built.

## What was built

- **Conversation engine** (`modules/voice/domain/conversation.ts`): one per call. Final transcripts only; a newer statement
  cancels the answer in the making; facts the caller states are kept and can be withdrawn by a correction; up to five
  problems with category and status; no repeated question, four questions in a row at most; two failed turns reach a person.
- **Reply validation**: not spoken if it claims an action was done, contains a link, cites a passage not supplied, or says a
  figure found nowhere in the approved text, passages or the caller's words.
- **Capabilities**: a request is checked against the release. Anything beyond "allow" escalates. Nothing is executed.
- **Model requests**: through the existing adapters, admitted by the database under the model register, provider switches,
  workspace AI policy, budget, daily quota and spend limits, at most 200 a call.
- **Knowledge**: only the release's documents, published to customers and current. Passage ids are recorded with each reply.
- **Records**: conversation state, and for each reply its turn, model request, language, passages, outcome and reason.
- **Handover**: closing the audio now continues to the workspace's forwarding number. Without one, the caller is told the
  platform cannot help on this call.
- **Publish gate**: suite `voice-agent-2` adds five cases with a made-up misbehaving model.

## Where conversation data lives

What is said is held in the media process for the length of the call and is not stored. Consequences: if that process stops,
the conversation cannot be resumed; nothing can be summarised or continued by email afterwards. Text is redacted for card
numbers and similar before it is sent to a model; the model provider receives it, and its retention is what the model register
records.

## Not built

| Mandate area | Missing |
|---|---|
| Customer context | nothing is read about the caller: no identity (Phase 7) |
| State machine | 7 states, not the 15 listed; no suspended, expired or waiting-for-context |
| Summaries | none; older turns survive only as facts and problems |
| Uncertainty | one category per reply, reported by the model itself and not measured |
| Contradictions | only those the model notices and marks as withdrawn facts |
| Model fallback | none: a failed request is not moved to another provider |
| Streaming replies | the whole answer is generated before speech starts |
| Silence | nothing happens if the caller says nothing after a question |
| Email continuity | no contract implemented |
| Admin pages | two read routes, no page |
| Latency | measured in logs, never observed; no target is claimed |

## Defects and risks

| Id | Severity | Issue | Closes when |
|---|---|---|---|
| P6-R1 | High | Nothing compiled or run | Phase 13 |
| P6-R2 | High | Action-claim detection is a short list of phrases in en, fr and pt; other wordings, and all Arabic, pass | a measured classifier, or a second model check |
| P6-R3 | High | The model's output shape and quality with a real provider have never been seen | evaluation against approved models |
| P6-R4 | Medium | Whether Twilio continues to `Dial` after the platform closes a stream is from its documented behaviour, not observed | a real call |
| P6-R5 | Medium | Queued AI tasks do not count live-call spend against the workspace's monthly budget (live requests count both) | the task guard includes `app.ai_live_request` |
| P6-R6 | Medium | A reply can start while the caller is already speaking again | the turn engine holds a reply while speech is detected |
| P6-R7 | Medium | Prompt injection is limited by what the model can do (nothing), not prevented; it can still say wrong things that pass the checks | adversarial evaluation |
| P6-R8 | Medium | Fixed phrases are untranslated-reviewed drafts | translator and lawyer review |
| P6-R9 | Low | A figure check by substring can accept a number that appears inside a longer one | stricter matching |

## Handover to Phase 7

Phase 7 receives: `decideCapability`'s `identity` level (always 0 today), the `uncertainty` and `capability` columns on
`app.voice_response`, and escalation reasons. It must supply verified identity before any customer record is read.

## Tests

Written: `modules/voice/test/conversation.test.ts`, and the five suite cases. Run: none. Totals, migration results, isolation,
concurrency, failure injection and regression results: none exist.

## Review

No independent reviewer took part. The author read the code and fixed: a promise of a person where there was none; silence
when the language changed mid-answer; lost speech after a transcription reconnect going unmentioned.
