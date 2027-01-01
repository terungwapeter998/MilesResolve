# Phase 24: continuity rules (`continuity-1`), window 72 hours

| Situation | Outcome |
|---|---|
| no sender | IDENTITY_UNRESOLVED, own conversation |
| same sender's conversation belongs to another customer | CONFLICTING_EVIDENCE, kept apart |
| several same-sender conversations | MANUAL_REVIEW_REQUIRED |
| one same-sender conversation, same connection | CONFIRMED (same_sender) |
| customer's conversation elsewhere, address unverified | CONTINUITY_CANDIDATE |
| exactly one, address verified | CONFIRMED (verified_customer) |
| several, address verified | MANUAL_REVIEW_REQUIRED |
| otherwise | NEW_CONVERSATION_REQUIRED |
| valid handoff code | CONFIRMED (handoff_code) |
| a person adds a message | CONFIRMED (human_confirmed) |

Deterministic for the same inputs (unit test over 1,728 combinations). CONTINUITY_REJECTED is recorded when a person
separates a message into a conversation of its own. A message is evaluated once: a later identity link does not re-evaluate it.
