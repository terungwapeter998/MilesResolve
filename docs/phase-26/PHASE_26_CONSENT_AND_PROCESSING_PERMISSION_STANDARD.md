# Phase 26: consent and processing permission

**Consent** (`app.consent_record`): purpose, given or withdrawn, wording version, how and where collected, evidence, optional
expiry. Append-only; the newest row per customer and purpose holds.

**Restriction** (`app.processing_restriction`): `ai_processing` or `reply_send`, applied or lifted, with a basis. Append-only.

| Restriction | Enforced |
|---|---|
| `ai_processing` | each new model attempt for a task tied to that customer's message is refused |
| `reply_send` | a reply is denied when claimed for sending |

**Recording a withdrawal does not itself restrict anything.** Record the restriction too. Expiry is shown but not enforced.
Contact preferences (Phase 24) remain the authority for channels.

Not covered: tasks with no linked customer, evaluation and embedding calls, customer self-service.
