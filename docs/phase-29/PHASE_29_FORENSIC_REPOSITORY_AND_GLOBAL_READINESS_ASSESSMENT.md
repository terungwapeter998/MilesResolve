# Baseline before Phase 29

Evidence is from reading the source; nothing was run. This was a targeted reading of what Phase 29 builds on, not a full audit of Phases 0–28.

| Area | Finding | Class |
|---|---|---|
| Architecture | TypeScript modular monolith on PostgreSQL with forced row security; Docker Compose, no cloud provider or infrastructure-as-code | verified |
| Regions | none; ADR-027 records single region | missing |
| AI region filter | tenant policy `regions` filters models by `ai.model.region` (Phase 12) | implemented, unverified |
| Identity for machines | service principals and digest-only service credentials (Phase 6) | implemented, unverified |
| Outbound transport | HTTPS only, no redirects, private addresses refused at connect time (`libs/transport`) | implemented, unverified |
| Public API, outbound webhooks, SDK | none | missing |
| Idempotency | `app.idempotency_record` (Phase 7) | implemented, unverified |
| Recovery, privacy, commercial | Phases 26–28 written, never run | implemented, unverified |

Defects found and fixed while building: seat limits would have counted service accounts; two flaws in the Phase 28 commercial migration (grant revocation unauthenticated, invoice numbering callable by anyone).

Provider AI regions are what an operator typed into `ai.model.region`: asserted, not verified.
