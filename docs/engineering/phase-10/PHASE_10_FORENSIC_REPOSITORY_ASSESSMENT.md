# Phase 10: forensic repository assessment and upstream verification

Written 2026-12-28 by the implementing agent. Not independently reviewed. Covers deliverables 1 and 2 of the mandate.

## Baseline
- Repository `MilesResolve`, base commit `2ec6f58` on `phase-9-customer-identity`; Phase 10 on `phase-10-interpretation`.
- `2ec6f58` committed the Phase 9 and AI runtime work as it stood. `.claude/`, `graphify-out/` and root `CLAUDE.md` were left out.
- Node 24.19.0; TypeScript run directly by Node; PostgreSQL through `pg`. Modular monolith with four registered modules
  (`identity-access`, `interaction`, `customer`, `ai-runtime`), none allowed to import another. Hosts in `apps/` wire them.
- Processes: `ingest`, `worker`, `console`, plus the `ai-admin` operator CLI.

## Test evidence at the baseline
| Check | Result |
|---|---|
| Type check | pass |
| Unit tests | 181 pass |
| Architecture tests and dependency check | 15 pass, 0 violations |
| Migration and workflow policy | 0 violations |
| `rls`, `signed_context`, `tenant_registry`, `identity` suites | 47, 38, 51, 88 cases, 0 failed |
| `event`, `customer`, `ai` suites | 69, 23, 11 cases, 0 failed |
| `data_integrity` suite | 32 cases, **1 failed** |

The failure: the table-ownership check lists tables from five schemas and omits `ai`, so `ai.model`, `ai.prompt`, `ai.route`,
`ai.evaluation` and `ai.change` show as "listed but absent". The tables exist; the check is wrong. Fixed as the first
Phase 10 commit.

Not run: Keycloak end-to-end, Linux CI, process and performance measurements.

## Upstream phases
| Phase | Classification | Basis |
|---|---|---|
| 0 to 3 | DOCUMENTED_ONLY | Documents under `docs/phase-0` to `phase-2`; not audited here |
| 4 delivery platform | UNKNOWN | CI workflow and policy checkers exist; hosted CI and branch protection not checked |
| 5 tenancy | VERIFIED_IMPLEMENTED (local suites) | signed tenant context, forced row security, lifecycle |
| 6 identity and access | VERIFIED_IMPLEMENTED (local suites) | Keycloak end-to-end not rerun |
| 7 persistence integrity | PARTIALLY_IMPLEMENTED | one suite check did not cover the `ai` schema |
| 8 events and intake | VERIFIED_IMPLEMENTED (local suites) | signed intake, outbox, idempotent consumers |
| 9 customer identity | INCOMPLETE | own assessment says FAIL: performance unmeasured, no independent review, late additions lack tests |

"Verified" means the suites passed on this machine. It is not an independent security review.

## What Phase 10 can build on
| Need | Exists | Location |
|---|---|---|
| Original message kept unchanged | yes | `app.inbound_receipt` (`libs/interaction/sql/001`) |
| Text extraction, limited login for content | yes | `modules/interaction/domain/text.ts`, role `mr_content` |
| Tenant context from the server only | yes | `libs/tenant-context` |
| Outbox and idempotent delivery | yes | `libs/events` |
| Model gateway: adapters, routing, budgets, redaction, evaluation gate, ledger | yes, uncertified | `modules/ai-runtime` |
| Basic classification | yes | `triage`: one intent, urgency, sentiment, summary |

## Gaps that shape the design
1. `app.ai_task` is unique on `(tenant_id, task, receipt_id)`: a message can never be reprocessed.
2. `triage` has no language, evidence, multiple intents or versioned result.
3. Redaction changes text length before the model sees it, so model-reported character offsets would point at the wrong text.
4. No conversation or thread model exists. Conversation-level understanding has no data to work on.
5. No target languages are decided and no labelled data exists beyond 24 synthetic English triage cases.
6. No provider key has been used here; no real model quality, latency or cost figure exists.
7. Triage results live only in the gateway's proposal table, which is a review queue, not an interpretation record.

## Risks
| Risk | Effect | Handling |
|---|---|---|
| Building on an uncertified Phase 9 | defects surface later | slice 1 does not depend on customer identity |
| Model quality unknown | wrong labels | nothing acts on a label; a model cannot run without a passed evaluation |
| Gateway not independently reviewed | shared weakness | reused rather than duplicated; review still pending |

## Recommendation
Proceed with a first slice: single-message interpretation through the existing gateway, owned by a new `interpretation`
module. Do not start conversation understanding, summaries or calibration until a conversation model, target languages and
real evaluation data exist. The Phase 10 disposition is BLOCKED for those until then.
