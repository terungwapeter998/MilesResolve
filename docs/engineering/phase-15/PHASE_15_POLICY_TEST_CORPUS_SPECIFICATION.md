# Phase 15 — Scenario corpus

Synthetic, written by the implementer, **never executed**. Expectations were checked only by reading them against the
engine. Files in `modules/policy/config/`; the Phase 14 seed is `modules/evaluation/config/seed-policy.dataset.json`.

| Scenario | Covered by |
| --- | --- |
| Refund eligibility, amount above payment, large amount | `refund-eligibility` |
| Return window (day 30 and 31), damaged goods, missing delivery | `refund-eligibility` |
| Order cancellation, expired evidence | `order-cancellation` |
| Address change, identity uncertainty | `address-change`, `identity-before-refund` |
| Subscription cancellation | `subscription-cancellation` |
| Missing evidence, conflicting facts, customer claim not believed | `refund-eligibility`, seed |
| Jurisdiction differences, unknown jurisdiction, other currency | `region-large-refund` |
| Platform restriction | `identity-before-refund` (its own cases only) |
| Human review | several |

**Not covered:** duplicate records; conflicting tenant policies; platform and tenant policies combined; suspended,
scheduled and expired versions; exceptional conditions. A policy's own cases test one document, so combinations need
integration tests.

The corpus is not independent evidence. Acceptance needs cases from someone who did not write the engine or the policies.
