# Phase 24: decisions

1. **Store conversations** instead of computing them: a computed grouping cannot record evidence or a correction.
2. **Rules in TypeScript, invariants in SQL**: rules change; "never join two customers" must not.
3. **Prefer separation**: a matching unverified address yields a candidate for a person, never a join.
4. **Handoff code given by an agent** and redeemed by an agent: automatic redemption would need the worker to read
   message content, a wider privilege.
5. **Takeover by refusal triggers**, not by cancelling runs: holds for any writer. A run already composing finishes
   its current step.
6. **One advisory lock per workspace** for placement: simple and correct; it serialises a busy workspace.
8. **Web chat by invitation** (owner delegated the choice): no anonymous traffic or new login; the cost is that a
   link is a bearer credential. Polling instead of a persistent connection. `interaction.received` v2 for the channel,
   leaving v1 frozen.
7. **Extend Phase 20 permissions** instead of new ones: the people are the same support staff.
