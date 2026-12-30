# Phase 12 — Invariants

> Written 2026-12-30 by the author of the code. Not independently reviewed. No real provider has been called.

A: `ai_check.mjs`. R: `rules.test.ts`. G: `gateway.test.ts`. O: `ai-operations.test.ts`. Owner of all: ai-runtime.

| Invariant | Rule | Enforcement | Evidence |
|---|---|---|---|
| INV-001 | authorized caller | database permission on enqueue | A: a person cannot write what a model said |
| INV-002 | one tenant | signed token, RLS | A: another tenant sees and runs nothing |
| INV-003 | client cannot name a tenant | tenant only in the token | signed_context suite |
| INV-004 | eligible model | ineligible() | R: every condition; G: generated eligibility |
| INV-005 | disabled provider | attempt guard | A: a disabled provider receives nothing |
| INV-006 | disabled model | attempt guard | A: models and tasks move only between allowed states |
| INV-007 | unregistered adapter | fixed adapter map; route check | A: a route cannot name an unregistered model |
| INV-008 | server-side credentials | key files read by the worker | O: a replaced key is used |
| INV-009 | disclosure policy | eligibility and attempt guard | A: a tenant rule tightened still stops the request |
| INV-010 | output authorizes nothing | proposals only | A: a new message becomes a proposal that waits |
| INV-011 | invalid output refused | validate() | R: exact shape |
| INV-012 | durable identity | task then attempt before sending | A: a request with no recorded outcome |
| INV-013 | legal transitions | state triggers | A: models and tasks move only between allowed states |
| INV-014 | completion record | attempt settled; task finished | A: several |
| INV-015 | usage provenance | `estimated` flag | A: a request the provider may have run |
| INV-016 | precise money | integer micros, rounded up | R: cost; G: cost properties |
| INV-017 | no other tenant's budget | per-tenant sum under lock | isolation by RLS; no dedicated case |
| INV-018 | no concurrent overspend | advisory lock in guard | A: the budget stops requests (sequential; no parallel case) |
| INV-019 | retry rules | retryable() | G: retry; A: not sent again |
| INV-020 | fallback keeps constraints | same eligible list; guard per attempt | A: tenant provider restriction holds |
| INV-021 | unknown is not "did not run" | submission_unknown keeps the reservation | A: marked unknown |
| INV-022 | history not rewritten | settle once, append only, hash chain | A: record cannot be forged |
| INV-023 | reconciliation idempotent | one settlement per attempt | guard; late usage is not reconciled |
| INV-024 | no partial publication | `publish` in one transaction | not tested |
| INV-025 | configuration identified | route, prompt and price versions stored | A: an attempt keeps the price |
| INV-026 | cache | no cache exists | not applicable |
| INV-027 | no prompt content in logs | codes and counts only | log canary test |
| INV-028 | no unbounded retry | 2 tries per model, 5 minute deadline | R: retries bounded |
| INV-029 | cancellation distinct | tasks cannot be cancelled except agent runs | partial |
| INV-030 | no bypass | architecture test | ai-gateway.test.mjs |

Gaps: INV-017 and 018 lack a dedicated concurrent test; 023 does not cover late provider reports; 024 untested; 029 partial.
