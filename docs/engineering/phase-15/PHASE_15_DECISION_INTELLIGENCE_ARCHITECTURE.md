# Phase 15 — Decision intelligence

In this subsystem "intelligence" is composition and analysis around a deterministic core. No model is called.

| Function | Behaviour |
| --- | --- |
| `decide` | server facts plus stated facts, policies in force, stored record |
| `simulate` | a stored or unsaved document, alone, in force, and in place of its key; makes no decision, counts the use |
| `replayDecision` | the same versions again (does it reproduce), and today's versions on the same facts |
| `impact` | how up to 200 recent decisions would change under a version; states its limits |
| `coverage` | how often each rule matched in records |
| explanation | outcome, reason codes, deciding rule, matched and undetermined rules, missing facts; no generated prose |

## Where AI may stand

A model's extraction can enter only as `ai_extracted`, and counts only if a policy lists that authority. A model cannot
write, approve, publish or suspend a policy: each needs a signed-in person with the permission. No outcome depends on a
confidence score.

A policy author can choose to accept `ai_extracted` or `customer_assertion` for an input that matters. Reviewers have to
look at `accept` lists; nothing forbids it.
