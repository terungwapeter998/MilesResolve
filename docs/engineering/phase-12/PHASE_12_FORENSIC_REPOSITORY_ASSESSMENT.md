# Phase 12 forensic repository assessment

Baseline: branch `agent-small`, commit `af9d566`, 2026-12-29. Main folder on `phase-11-knowledge` at the same commit, with no
tracked changes. Nothing is pushed. Node 24 runs the TypeScript directly; PostgreSQL 16; modular monolith.

Method: the source was read, not inferred from earlier reports. "Read" below means the finding comes from the code and has not
yet been reproduced by a test.

## What exists

The gateway the brief asks for is largely present as `modules/ai-runtime` (BC-07) with `libs/ai-runtime/sql/001`–`004`.
Phase 12 extends it. A second gateway would duplicate ownership (stop condition 4).

| Capability | State | Where |
|---|---|---|
| Provider-neutral contract and three adapters (OpenAI, Anthropic, Gemini), fixed hosts, no SDK | implemented | `domain/contract.ts`, `adapters/providers.ts` |
| Closed set of tasks; callers pass a message id, never a prompt | implemented | `domain/rules.ts`, `application/run.ts` |
| Model registry, versioned prompts and routes, evaluations, operator authentication | implemented | `001_ai_runtime.sql`, `apps/ai-admin` |
| Deterministic eligibility with recorded exclusion reasons | implemented | `ineligible()`, `ai_task.routing` |
| Atomic per-tenant monthly budget, per-request cap, concurrency limit | implemented, see F4 | `ai_attempt_guard` |
| Attempts, estimated-or-reported flag, hash-chained ledger | implemented, see F3 | `ai_attempt`, `ai_event` |
| Redaction before disclosure, classification, retention and region rules | implemented, see F9 | `redact`, `classify`, `ineligible` |
| Local validation of every answer; human review of proposals | implemented | `validate`, `ai_proposal_guard` |
| Streaming, caching, multimodal, tool execution | absent by design | no requirement found |

## Findings, most serious first

| Id | Finding | Evidence | Invariant or gate |
|---|---|---|---|
| F1 | Recovery repeats a request the provider may have billed. A task left `running` for ten minutes is re-run, even when an attempt has no recorded outcome; up to three such requests. The attempt stays blank forever. | read: `run.ts` `prepare` | INV-021, G22, G34, stop 13 |
| F2 | A provider response is read into memory whole before the 1 MB limit is applied. | read: `providers.ts` `readCapped` | §16.1, G38 |
| F3 | An attempt does not record which price it was costed with. Model prices are updated in place. | read: `ai_attempt` columns | INV-025, §13.7, G24 |
| F4 | The budget reserves an estimate (bytes/3 + 200), not an upper bound. A request can cost more than was reserved and pass the limit. | read: `estimateTokens` | INV-018, G25 |
| F5 | There is no provider registry and no provider-wide emergency disable; only models can be disabled. | read: schema | INV-005, G07, §18.4 |
| F6 | A timeout or lost connection is retried on the same model and then others. The worst case is charged to the budget, but the provider may bill twice. No total deadline; up to ten attempts. | read: `runNext` | §15.1, G27 |
| F7 | Nothing stops code elsewhere from calling a provider host directly. Module imports are restricted, host strings are not. | read: `check-deps.mjs` | INV-030, G05 |
| F8 | Evaluation runs are real billed requests that are not recorded as attempts or counted against any budget. | read: `evaluate.ts`, `cli.ts` | G23 |
| F9 | Between choosing models and sending, the database re-checks enablement, provider and model state, but not classification, retention or region. | read: `ai_attempt_guard` | INV-009, G15 |
| F10 | The circuit breaker is per provider, in memory, and lets every request through when the open period ends. | read: `createBreaker` | §15.2, G28 |
| F11 | No context-window limit is registered or checked. | read: `ai.model` | §8.1 |
| F12 | AI work emits log lines only: no metrics for cost, failures, latency or unknown outcomes. | read: `apps/worker` | §20.1, G35 |
| F13 | Model and task states have guards but no complete transition table; `DISABLED` can return to `APPROVED` on any old passed evaluation. | read: `model_guard` | INV-013, §7.2 |
| F14 | A price is in millionths of a US dollar with no currency column. | read | §13.5 |

Stop condition 13 applied to F1.

## Fixed after this baseline (2026-12-29)

- F1: a task with an earlier request the provider may bill is ended, not re-sent. A blank attempt is recorded as
  `submission_unknown` and keeps its reservation. A person may ask again. A late answer is discarded; its real usage is
  not reconciled. Tests: `ai_check.mjs`, `interpretation_check.mjs`.
- F2: the response is counted as it arrives and cut off at 1 MB. Test: `providers.test.ts`.
- F3: the database stamps each attempt with the pricing version and unit prices, and refuses a new price under an old
  version name. Attempts made earlier have none.
- F4: the reservation is the byte length of everything sent, including the answer schema, plus 1,000 tokens, which bounds
  input tokens for any tokenizer. The margin for provider-added text is an assumption to confirm with real requests.
  Reservations are about three times larger, so a per-request cap may now refuse a request it allowed before.
- F5: `ai.provider` registry. A provider receives nothing unless `ACTIVE`, which needs a passed evaluation by one of its
  models; disabling it stops the next request, including a retry. Smaller than the brief's §7: no accounts, endpoints,
  regions per provider or `DEGRADED` state, and validation is the evaluation only.
- F7: `tools/architecture/test/ai-gateway.test.mjs` fails the build if anything but the adapters names a provider address,
  or anything but the worker and operator tool builds a provider. An address assembled at run time would get past it.
- F9: the database re-checks retention, region and data class, with provider and model state, before every request.
- F6: only a rate limit or overload is sent again or elsewhere without a person asking; a timeout, lost connection or server
  error is not. No request starts more than five minutes into a task. Availability is lower for it.
- F11: a model may declare `max_input_tokens`; it is not sent more. The example models declare none.
- F8, corrected: each evaluation row already stores its token counts and calculated cost. It is platform spend, outside any
  tenant budget. A run that stops part way records nothing.
- F10: the breaker is per model and lets one probe through. It is still held in memory, per process.
- F13: the database enforces which states a model and a task may move between; re-enabling a disabled model needs an
  evaluation passed since. Written, not yet run.
- F14: unchanged. All prices and budgets are millionths of a US dollar; there is no second currency.
- F12, corrected: request counts by provider and outcome were already exported. Cost, tokens and time are now too, with
  estimated kept apart from reported.

## Gate status at baseline

PASS needs evidence produced in this phase, so nothing is PASS yet.

- Present in code, awaiting Phase 12 verification: G04, G08, G10, G11, G12, G13, G14, G18, G19, G20, G21, G40.
- Partial: G05, G06, G15, G16, G17, G23, G24, G25, G26, G27, G28, G29, G32, G33, G34, G36, G38.
- Not built: G07, G09, G31, G35, G37 (needs provider keys), G39.
- Not applicable unless a requirement appears: G30.
- Cannot be met by the same author: G42 (independent review).
- G01–G03 are the subject of these documents.
