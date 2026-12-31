# Phase 15 — Evaluation

`evaluate(versions, facts, context, at)` in `modules/policy/domain/evaluate.ts`; engine `policy-engine-1`.

1. No version in force → `POLICY_UNAVAILABLE`.
2. Per version: invalid document → `EVALUATION_ERROR`; outside its scope → `NOT_APPLICABLE`; suspended →
   `POLICY_UNAVAILABLE`; scope unknown → more evidence.
3. Facts are resolved per declared input: missing, unaccepted authority, stale, or conflicting. None of these is `false`.
4. Three-valued logic over `all`, `any`, `not`, `present` and comparisons. Different currencies are not comparable.
5. Unmet required inputs block a permissive result. Conflicting facts send it to a person.
6. Combine (see the precedence model).

**Determinism.** No clock, randomness or I/O; inputs sorted; integers only; day counts use calendar days in the policy's
zone. The one environmental input is the runtime's time zone database, recorded with each decision.

**Limits.** Document 32,000 characters; 50 inputs; 100 rules; depth 6; 40 nodes per expression; lists of 100; 100 facts
per request. There is no evaluation timeout: the bounds keep work proportional to document size.

**Operators.** `eq ne lt lte gt gte in within_days older_than_days`; a comparison may name another fact of the same type.

`INDETERMINATE` is defined but this engine never produces it: uncertainty is reported as a need for evidence or review.
