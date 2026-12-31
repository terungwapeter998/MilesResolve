# Phase 15 — Integration with Phase 14

Added, **never run**:

- capability `policy_decision` (migration `evaluation/004`, `domain/case.ts`);
- `policyTarget` in `apps/eval-admin/adapters.ts`: the engine on the case's own policy, no model, no cost;
- `seed-policy.dataset.json`: five cases on missing, stale, unaccepted and conflicting facts;
- runs record `engineVersion` and are labelled fully reproducible.

Expected fields are written from requirements; no model judges them.

**Limits:** each case embeds one policy, so published versions and combinations of policies are not evaluated. The seed set
is small, visible and by the implementer: not enough for a gate. No quality gate or threshold was defined for decisions,
and production quality monitoring does not watch them.
