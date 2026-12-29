# Phase 10 slice 1: single-message interpretation

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans (inline). Steps use checkboxes.

**Goal:** versioned, evidence-linked, tenant-isolated interpretation of one message, with no authority.
**Architecture:** the existing AI gateway calls the model; a new `interpretation` module verifies evidence and owns the row.
**Tech:** TypeScript on Node 24 (no build), PostgreSQL, `node --test`, the Python cluster harness. No new dependency.
**Spec:** `docs/superpowers/specs/2026-12-28-phase-10-interpretation-slice-1-design.md`

## Global constraints
- No module imports another; `apps/` wires them. `domain/` imports no I/O.
- The row stores codes and offsets, never message words. Offsets are code points, half-open, over `textOf()` output.
- No numeric confidence. No result causes an action.
- Commit after each task with the session's attribution line.

## Review focus
1. Quote containing a redaction placeholder → maps to the whole original address.
2. Emoji or combining marks before a quote → offsets still slice the right words.
3. Message erased while the model is working → nothing is recorded.
4. Same event delivered twice → one task, one row.
5. Person asks again while a task is queued → same task, no new generation.

### Task 1: fix the ownership check
- [ ] `security/tests/rls/run_data_integrity_tests.py`: add `'ai'` to the schema list; suite passes 32/32. Commit.

### Task 2: shared sensitive-text finder
Files: create `libs/foundation/src/sensitive-text.ts`, `libs/foundation/test/sensitive-text.test.ts`; modify `modules/ai-runtime/domain/rules.ts`.
Produces: `findSensitive(text): { kind: "email"|"card"|"phone"; start: number; end: number }[]` (UTF-16, sorted, non-overlapping);
`redact(text)` keeps its result and adds `spans`.
- [ ] Failing tests: spans slice the address, card (Luhn) and phone; a non-Luhn long number is a phone; no overlap.
- [ ] Implement; existing redaction tests stay green. Commit.

### Task 3: interpretation domain
Files: `modules/interpretation/domain/{taxonomy,schema,evidence,interpret}.ts`, `test/{evidence,interpret}.test.ts`; register in `architecture/module-map.json`.
Produces:
- `locate(quote, sent, original, spans): { start, end, repeated } | null`
- `interpret(value, { sent, original, spans, riskReasons }): { ok: true; status: "completed"|"review_required"; result } | { ok: false; problem: "invalid_evidence"|"invalid_language"|"too_many" }`
- `OUTPUT_SCHEMA`, `SCHEMA_VERSION = 1`, `TAXONOMY_VERSION = "v1"`, `score(value, sent): Record<string,string> | null`
- [ ] Failing tests for review-focus 1 and 2, fabricated quote, empty quote, each review rule, `und`, over 40 items.
- [ ] Implement. Commit.

### Task 4: gateway extension
Files: `libs/ai-runtime/sql/002_interpret_task.sql`; `modules/ai-runtime/{domain/rules,application/run,application/evaluate,application/govern,api/index}.ts`; manifest, `schema_files.py`.
Produces: `TaskName` includes `"interpret"`; `enqueue(tx, task, receiptId, correlationId, generation = 0)`;
`requestAgain(tx, task, receiptId, correlationId): Promise<string>`;
`Deps.sinks?: Partial<Record<TaskName, (tx, r: SinkInput) => Promise<string | null>>>` with
`SinkInput = { taskId, receiptId, generation, value, sent, original, spans, riskReasons, model, promptVersion, routeVersion, correlationId }`;
`evaluate(..., project?)`; `PolicyInput.automaticInterpretation?: boolean`.
- [ ] Unit test: `project` returning null counts the case as invalid.
- [ ] Migration and code. Existing AI suite stays green. Commit.

### Task 5: record, event, wiring
Files: `libs/interpretation/sql/001_interpretation.sql`, `libs/events/contracts/interpretation.completed.v1.schema.json` + lock,
`modules/interpretation/{application/record,api/index}.ts`, `apps/worker/{ai,consumers}.ts`, `apps/console/api.ts`,
`apps/ai-admin/cli.ts`, `config/interpret.{prompt.txt,dataset.json}`, `architecture/data-ownership.json`,
`security/tests/rls/{interpretation_check.mjs,run_interpretation_tests.py}`, CI workflow, data dictionary.
Produces: `record(tx, SinkInput): Promise<string | null>`; `interpretationsFor(tx, receiptId)` (needs `ai.read`).
- [ ] Failing database tests: record and event; no words stored; other tenant sees nothing; a person cannot insert or update;
  fabricated evidence records nothing; review-focus 3, 4, 5; reprocessing keeps generation 0; erasure empties the result.
- [ ] Implement until green. Commit.

### Task 6: verify and report
- [ ] `npm run verify`, both policy checkers, all nine suites, `graphify update .`
- [ ] Write `docs/engineering/phase-10/PHASE_10_SLICE_1_REPORT.md`: what ran, results, gate matrix, what is not done. Commit.
