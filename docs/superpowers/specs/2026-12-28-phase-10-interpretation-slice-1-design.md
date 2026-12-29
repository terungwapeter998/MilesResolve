# Phase 10, slice 1: single-message interpretation

Date 2026-12-28. Evidence: `docs/engineering/phase-10/PHASE_10_FORENSIC_REPOSITORY_ASSESSMENT.md`.

## Intent
Turn one customer message into a versioned, evidence-linked, tenant-isolated interpretation that carries no authority.

**Goals:** language, several intents and topics, entities, sentiment, urgency signals, abstention, evidence checked against
the original text, reprocessing that keeps history, an event when a result is recorded.

**Non-goals in this slice:** conversations, summaries, translation, human correction, calibration, confidence scores,
business-reference verification, screens.

**Anti-goals:** a second model gateway; a second copy of message content; any path from a result to an action.

## Approaches
1. **Gateway does the model call, a new module owns the result (chosen).** Reuses budgets, redaction, routing, evaluation
   gate and ledger. Costs one extension point in the gateway.
2. A standalone engine with its own model calls. Duplicates all of the above.
3. Put results inside `ai-runtime`. Smallest diff, but mixes business meaning into the gateway.

The user approved approach 1 and this slice on 2026-12-28.

## Design

### Flow
`interaction.received` → consumer `ai.enqueue` queues task `interpret` (only if the tenant turned it on) → gateway redacts,
routes and calls the model → gateway checks JSON shape → host hands the value to `interpretation`, inside the same
transaction that finishes the task → `interpretation` locates evidence, applies rules, inserts one row, publishes
`interpretation.completed`.

### Module boundaries
- `modules/interpretation` (BC-08): `domain/` taxonomy, output schema, evidence location, rules; `application/` record and
  read; `api/`. Imports no other module.
- `ai-runtime` gains the task name, `requestAgain` (next generation) and `Deps.sinks`: a host-supplied function per task
  that stores the result and returns a problem code or null.
- `libs/foundation/src/sensitive-text.ts`: the email, card and phone finders, shared by redaction and by entity rules.
- `apps/worker` wires the two modules.

### Evidence (builder's call)
The model returns **exact quotes, never offsets**. The system finds each quote in the text the model was given, then maps
it back to the original through the redaction spans. A quote that is not there rejects the whole answer
(`invalid_evidence`): a model that invents evidence is not trusted for the rest.

Offsets are Unicode code points, half-open, over the text from `textOf()`. The row stores the SHA-256 of that text. A
quote occurring more than once takes the first occurrence and is marked `repeated`.

**The row stores codes and offsets, never words.** Values are read from the source message by whoever may read content, so
erasing a message removes them. The result is also emptied on erasure.

Email addresses, phone numbers and card numbers are found by rule on the original text (the model never sees them).

### Uncertainty (builder's call)
No numeric confidence: a model's own figure is not calibrated and nothing here could calibrate it. The model states
`abstention`: `none`, `ambiguous`, `insufficient_context` or `unsupported_language`. Status is `review_required` if
abstention is not `none`, there is no intent, the model asks for a person, or the message matches a risk rule.
Otherwise `completed`.

### Lifecycle and identity
Processing states are the existing task states (`queued`, `running`, `succeeded`, `failed`, `denied`). A recorded result
never changes. Identity is `(tenant, receipt, generation)`: automatic work is generation 0; a person with `ai.use` may ask
again, which returns the unfinished task if there is one and otherwise adds the next generation. The newest generation is
current; older ones remain. Two workers cannot both record: the finished task refuses the second, and the row is unique.

### Taxonomy `v1`
Intents (hierarchical by prefix): `order.status`, `order.tracking`, `delivery.missing`, `product.damaged`,
`product.incorrect`, `return.request`, `refund.request`, `refund.question`, `cancellation.request`, `payment.problem`,
`billing.dispute`, `subscription.request`, `account.access`, `product.question`, `purchase.assistance`,
`complaint`, `technical.support`, `sales.inquiry`, `general.inquiry`, `unknown`.
Topics: `order`, `delivery`, `return`, `refund`, `payment`, `billing`, `subscription`, `account`, `product`, `technical`,
`privacy`, `other`.

### Languages
The model reports ISO 639 codes with a quote per segment; `und` when the text has no letters. **No language is claimed as
supported**: none is until evaluation data exists for it.

### Persistence and events
`app.interpretation`, forced row security, insert by the system only, no update except emptying on erasure.
`app.ai_task` gains `generation`. `app.ai_policy` gains `automatic_interpretation`, default off.
Event `interpretation.completed` v1: `interpretationId`, `receiptId`, `status`.

### Evaluation
A model cannot run `interpret` until it passes `interpret.dataset.json` (synthetic English, including refund question
versus request, mixed intents and injection attempts). Scoring compares primary intent, the intent set and abstention, and
counts an answer with unfindable evidence as invalid. It shows fitness to switch on, not production quality.

### Verification
Unit tests for location (emoji, combining marks, right-to-left, redacted quotes), rules and schema. Database tests for
isolation, idempotency, reprocessing, double completion, erasure, rejected evidence, injection and the event.

## Left open
Target languages, provider and key, conversation model, review and correction screens, capacity figures.
