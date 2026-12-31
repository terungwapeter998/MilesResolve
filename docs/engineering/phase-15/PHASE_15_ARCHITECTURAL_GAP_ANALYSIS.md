# Phase 15 — Gap analysis

| Required | Before | Now | Still missing |
| --- | --- | --- | --- |
| Policy representation and validation | none | `domain/document.ts` | |
| Deterministic evaluation | fixed SQL checks | `domain/evaluate.ts` | verification by execution |
| Lifecycle, versions, effective dates | none | migration 003 | verification |
| Separation of duties | none | enforced in the database, platform included | |
| Authority and precedence | none | layers, most restrictive wins | explicit override or exception mechanism (deliberately none) |
| Fact contract | none | typed, authority, age, conflicts | server providers for business records |
| Decision record and explanation | send and operation logs | `app.decision_record`, retention, erasure | export |
| Simulation, replay, impact | none | yes, with console screens | |
| Evaluation integration | none | `policy_decision` capability | an independent corpus |
| Observability | general | outcomes, time, missing facts, changes, simulations; six alerts | version usage |
| Gating real operations on a decision | none | none | Phase 16 |
