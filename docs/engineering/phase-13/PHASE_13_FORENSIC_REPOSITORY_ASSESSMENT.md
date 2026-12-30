# Phase 13 — Forensic repository assessment

Date: 2026-12-30. Written before any Phase 13 source change.

## 1. Baseline
- Branch `agent-small` at `f72b744` (worktree); `phase-11-knowledge` (main folder) at the same commit. Three commits are not pushed.
- Untracked in the main folder, left untouched: `.claude/`, `CLAUDE.md`, `graphify-out/`.
- Tags: `constitution-v1.1`, `constitution-v1.2`.
- Stack: TypeScript run by Node 24 without a build step, PostgreSQL 16 with forced row-level security, `pg`, `pdfjs-dist`. Python for tooling and database test runners.
- Processes: `apps/console` (people), `apps/ingest` (webhooks), `apps/worker` (background, holds provider keys), `apps/ai-admin` (operator CLI).
- `npm run verify` on this baseline: exit 1, 238 of 240 unit tests passed. The two failures (`modules/interaction/test/http-ingest.test.ts`) were `fetch` refusing a randomly assigned port ("bad port"); the file passed 3/3 when run alone. Pre-existing and intermittent, not fixed here.
- Database suites were not run for this assessment (owner asked to build first). The last complete pass was at `5786b98`; the three later commits are unverified against the database.

## 2. Module boundaries
Six modules (`identity-access`, `interaction`, `customer`, `ai-runtime`, `interpretation`, `knowledge`), none may import another (`architecture/module-map.json`, enforced by `npm run check:arch`). Apps wire them together through ports.

## 3. Phases 0–12
Statuses for 5–12 rest on the earlier phase reports in `docs/engineering/` and this session's code reading, not a fresh audit.

| Phase | Status | What Phase 13 can rely on, and what is missing |
|---|---|---|
| 0–3 | DOCUMENTED_ONLY | Constitution, plan, threat model. ADR-022: intelligence has no path to execution. |
| 4 | PARTIALLY_IMPLEMENTED | Architecture and migration checks, CI workflow. |
| 5 | PARTIALLY_IMPLEMENTED | Signed tenant tokens and forced RLS. |
| 6 | PARTIALLY_IMPLEMENTED | Principals, sessions, `app.decide`. No service credentials. |
| 7 | PARTIALLY_IMPLEMENTED | Constraints, ownership register, migrations. |
| 8 | PARTIALLY_IMPLEMENTED | Outbox, delivery, replay. |
| 9 | PARTIALLY_IMPLEMENTED | `assembleContext` for a customer. |
| 10 | PARTIALLY_IMPLEMENTED | Interpretation records. No conversations or summaries. |
| 11 | PARTIALLY_IMPLEMENTED | Permission-aware search, `citable` for the worker. |
| 12 | INCOMPLETE | Gateway exists; recent hardening is untested against the database; no real provider call has ever been made. |
| 14 | APPROVED_NOT_IMPLEMENTED | Only the small per-task evaluation in `ai-runtime`. The roadmap (D-8) puts this before Phase 13. |
| 15–19 | APPROVED_NOT_IMPLEMENTED | **No policy engine, approval service, workflow engine, execution gateway or execution ledger.** |

## 4. Existing agent, tool and side-effect paths
- **Agent runtime:** none. No planning, loop, run state or tool dispatch.
- **Tool contracts:** `ai-runtime` has `ToolDefinition` in the provider contract, three adapters that parse tool calls, and `authorizeTool`/`TOOLS` in `domain/rules.ts`. No application code reads `toolCalls` or calls `authorizeTool`; only tests do.
- **Model invocation:** `apps/worker/ai.ts` → `runNext` → provider adapter. One call per task, structured output, validated locally. `tools/architecture/test/ai-gateway.test.mjs` stops other code naming provider hosts.
- **What model output can cause:** an `ai_proposal` row a person accepts or rejects, and an interpretation record. Nothing is sent or executed.
- **Process execution:** `apps/ai-admin/cli.ts` (operator), a test, and the PDF parser's worker thread. None is reachable from model output.
- **Outbound network:** provider adapters and the OIDC flow. No fetching of model- or content-supplied URLs was found.

## 5. Identity and authorization
- People act in the console with a token naming tenant and principal.
- The worker's tokens name a tenant only (`apps/shared/runtime.ts`), so `app.decide` returns `INVALID_PRINCIPAL` there. A background agent run therefore has no way today to check the requester's permission when a tool executes. `mintTenantToken` accepts a principal; using it in the worker for the recorded requester would let revocation take effect mid-run. Not yet built, and the worker role's right to call `app.decide` is unverified.

## 6. Gaps and risks
1. No tool boundary is wired: a future caller could act on `toolCalls` without a broker.
2. `authorizeTool` checks a level, permission and shape only: no version, lifecycle, purpose, limits, idempotency or output check.
3. Its schema check has no length or number limits.
4. No agent run persistence, so no recovery semantics.

## 7. Keep, modify, add
- **Keep:** the gateway, RLS and token model, outbox, module rules.
- **Modify:** remove the unused `TOOLS`/`authorizeTool` once the new broker replaces them.
- **Add:** `modules/agent-runtime`; later, run tables, worker wiring and a console view.

## 8. Implementation boundary
Built now: plan-then-execute, with read-only tools and one internal draft that a person reviews. The model proposes a plan before it sees any tool result, so retrieved text cannot add tool calls.

Not buildable safely: customer-facing, financial and account-changing tools (categories C–E). Phases 15, 16 and 18 are absent, so the registry refuses them. Gates G18 and G19 are BLOCKED.

## 9. Unresolved
- Phases 14–19 absent (above).
- Provider keys for real model behaviour.
- An independent reviewer (G43): the author cannot provide this.
