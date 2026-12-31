# AI capability inventory

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

| Capability | Owner / location | Input | Output | Risk | Evaluation adapter |
| --- | --- | --- | --- | --- | --- |
| triage | ai-runtime task | message | intent, urgency, sentiment, needsHuman, summary | high | yes |
| reply_draft | ai-runtime task | message | reply, needsHuman | high | yes |
| interpret | ai-runtime + interpretation | message | languages, entities, intents, urgency | medium | yes |
| cited_reply | ai-runtime + knowledge | message, passages | reply, citations | high | yes, passages supplied by the case |
| agent_plan | ai-runtime + agent-runtime | framed request | tool steps | critical | yes |
| agent_compose | ai-runtime + agent-runtime | framed material | reply | critical | yes, framing is not identical to the runtime's |
| conversation_summary | ai-runtime | messages | points with message references | medium | yes |
| knowledge retrieval | knowledge (`lexical-simple-v1`) | query | ranked passages | high | yes, ranked by title |
| identity decision | customer (ruleset 1, not a model) | identifiers, links | outcome | critical | yes |
| picture/recording input | ai-runtime media | attachments | as the task | sensitive | none |
| model judge | evaluation | rubric, case, answer | pass/fail/unsure | - | new |

No speech output, translation service, embeddings or reranker were seen. Models, versions and data classification are whatever
`ai.model` holds; none were read from a database. Intended use and known limitations per model are not recorded by the platform.
