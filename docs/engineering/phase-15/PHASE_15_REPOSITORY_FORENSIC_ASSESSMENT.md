# Phase 15 — Repository forensic assessment

Assessed 2026-12-31 by reading the code. Branch `phase-11-knowledge` at `5952c64`, Node 24.19.0. Nothing was run.

## Shape

- TypeScript run directly by Node; PostgreSQL 16 with forced row-level security.
- Modular monolith: `modules/*` do not import each other; `apps/*` join them. Migrations in `libs/*/sql`, ordered by
  `db/manifest.txt`.
- `modules/policy` existed before this work: `sendPolicy`, `setSendPolicy`, `decisionsFor`, `operationTypes`,
  `setOperationRule`, `operationDecisions`.

## Findings

| ID | Finding | Consequence |
| --- | --- | --- |
| F-01 | Outbound actions are gated by fixed database rules (`app.send_refusals`, `app.operation_refusals`). There was no rule language, lifecycle, effective date, jurisdiction or fact contract | Phase 15 adds a new engine |
| F-02 | Execution triggers (`libs/execution/sql/001_execution.sql`, `002_operation.sql`) call those functions | Left untouched; gating operations on decisions is an owner and Phase 16 choice |
| F-03 | Slices of Phases 16, 17 and 18 already exist and are untested (`../PHASES_15_16_18_OUTBOUND_ACTIONS.md`) | The engine calls none of them |
| F-04 | `app.send_policy` and `app.operation_rule` change immediately, by one person | Governance gap, not changed |
| F-05 | Upstream work after the last passing test run has never been run or compiled | See the dependency verification |
| F-06 | The platform holds no order, payment or subscription records | The server can vouch for almost no business fact |

## Prior architecture

`docs/phase-2/13-authority-and-execution.md` (permit, deny or require approval; never permit on a missing fact) and
`docs/phase-2/09-bounded-contexts.md` (BC-09, Decision Authority). Phase 15 keeps both.

## Existing work preserved

Untracked `.claude/`, `CLAUDE.md` and `graphify-out/` were not part of this change. No historical migration was edited.
