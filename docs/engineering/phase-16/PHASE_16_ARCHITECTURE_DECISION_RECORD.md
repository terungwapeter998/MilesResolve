# Architecture decisions

1. **Build on `app.decide`, do not replace it.** Rejected: a second permission engine, which would give two answers to one question.
2. **The database computes every minimum and rechecks at use.** The TypeScript engine explains; it can only ask for more.
3. **A grant is a database row, not a signed token.** Nothing to forge, no keys, revocation is immediate. Rejected: signed tokens, which only help a verifier without database access; there is none.
4. **Rules only tighten.** There is no permit rule, so there is no precedence to resolve.
5. **Enforcement is off until a workspace turns it on.** Rejected: gating all actions at once, which would silently change existing behaviour.
6. **An action's existing approvals count.** Rejected: a second approval of the same payload.
7. **Operator grants, emergency access and delegation stay in Phase 6.** Rejected: duplicates.

These were chosen by one author. No independent review has taken place.
