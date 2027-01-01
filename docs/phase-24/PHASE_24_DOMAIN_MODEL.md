# Phase 24: domain model

| Entity | Table | Rules |
|---|---|---|
| Channel | `app.inbound_connection` (existing) | webhook or email |
| Endpoint | sender fields of a message | not an identity |
| Interaction | `app.inbound_receipt` (existing) | immutable except content erasure |
| Conversation | `app.conversation` | customer set once; handling with epoch; never deleted |
| Placement | `app.conversation_interaction` | one per message; moved only by a person |
| Continuity decision | `app.continuity_decision` | append-only; outcome, evidence, rule version |
| Handoff | `app.channel_handoff` | ready, completed or cancelled; expiry; digest only |
| Contact preference | `app.contact_preference` | append-only; any withdrawal holds |

Not modelled: customer session, participant, delivery attempt or receipt (Phase 18 owns attempts), context snapshot.
Retention: these tables hold identifiers only and are not purged; no retention period is set for them.
