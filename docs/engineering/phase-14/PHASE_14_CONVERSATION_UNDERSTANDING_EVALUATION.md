# Conversation understanding evaluation

Status: IMPLEMENTED at most. Nothing was run, compiled or tested.

Capabilities `triage`, `interpret`, `conversation_summary`. Interpret answers pass through `scoreForEvaluation`, so evidence
rules apply and fields compare as strings (`languages`, `entities`, `urgency` as sorted comma lists: use `expect.sets`).
Summaries are checked for shape and message references; their content needs a rubric and a person.
Ambiguity: `expect.abstain` or `acceptable`. Not covered: span-level entity metrics, multi-turn state beyond the messages
given. Scenarios S001-S015; datasets beyond the converted Phase 12 ones are unwritten.
