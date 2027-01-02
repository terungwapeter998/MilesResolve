// Takes one queued task to a proposal or a recorded failure. No database transaction is held while a provider is called.
import { createHash } from "node:crypto";
import { ProviderError, TRANSIENT, type Media, type ModelResponse, type Provider, type ProviderName } from "../domain/contract.ts";
import { mediaCapabilities, mediaDigest, mediaProblem, mediaTokens } from "../domain/media.ts";
import { ATTACHED, backoffMs, classify, costMicros, frame, ineligible, MAX_TRIES, passing, redact, reservedTokens, retryable, riskReasons,
  TASKS, validate, withMessages, withPassages, type Breaker, type ModelRecord, type QueueTask, type TaskName,
  type TenantPolicy } from "../domain/rules.ts";
import type { Span } from "../../../libs/foundation/src/sensitive-text.ts";

export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
export const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;
export interface Deps {
  inTenant<T>(work: (tx: Tx) => Promise<T>): Promise<T>;     // one short transaction
  content(receiptId: string): Promise<string | null>;         // supplied by the host: BC-03 owns the message
  providers: ReadonlyMap<ProviderName, Provider>;
  breaker: Breaker;
  log(name: string, fields?: Record<string, string | number>): void;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
  sinks?: Partial<Record<TaskName, Sink>>;                  // supplied by the host: who stores a task's answer
  references?: Partial<Record<TaskName, (tx: Tx, message: string) => Promise<Reference[]>>>; // supplied by the host: BC-06
  agent?: (run: AgentRun) => Promise<{ ok: boolean; outcome: string }>; // supplied by the host: the agent runtime
  /** Called in the transaction that ends an agent task without success, so that the host can announce what happened. */
  agentEnded?: (tx: Tx, end: { taskId: string; correlationId: string; outcome: string }) => Promise<void>;
  /** Stream answers from providers. They are still checked whole before anything uses them. */
  streaming?: boolean;
  /** Supplied by the host: the pictures and recordings of a message. Asked only when the workspace allows them. */
  media?: (receiptId: string) => Promise<Media[]>;
}
// Attachments go only with tasks whose answer does not have to quote the text it rests on.
const TAKES_MEDIA: ReadonlySet<TaskName> = new Set(["triage", "reply_draft"]);
// Answers drawn from one message only, so that erasing that message can remove them.
const CACHEABLE: ReadonlySet<TaskName> = new Set(["triage", "reply_draft", "interpret", "cited_reply"]);
const MAX_CACHED_BYTES = 32_000;
/** What the agent runtime is given: the message, who asked, and a way to ask a model under this task's budget and policy. */
export interface AgentRun {
  taskId: string; receiptId: string; requestedBy: string; correlationId: string; content: string;
  /** `input` must already be redacted and framed. `retrieved` is every other text that went into it, before redaction:
   *  it counts towards the data classification. Throws an Error whose message is a short code. */
  ask(name: "agent_plan" | "agent_compose", input: string, retrieved?: string[], options?: AskOptions): Promise<string>;
}
export interface AskOptions {
  signal?: AbortSignal; // the run's deadline or cancellation: it reaches the request to the provider
  replan?: boolean;     // recorded on the attempt
}
/** A published passage a task may draw on. Everything but the text is what a proposal keeps about a citation. */
export interface Reference { passageId: string; versionId: string; documentId: string; title: string; number: number; text: string; digest: string }
// These answer only from published passages: with none, no model is asked.
const NEEDS_REFERENCES: ReadonlySet<TaskName> = new Set(["cited_reply"]);

/** A shape-checked answer, handed over inside the transaction that finishes the task. */
export interface SinkInput {
  taskId: string; receiptId: string; generation: number; value: Record<string, unknown>;
  sent: string; original: string; spans: Span[]; riskReasons: string[];
  model: string; promptVersion: number; routeVersion: number; correlationId: string;
}
/** Null when stored; otherwise a short code, having written nothing. */
export type Sink = (tx: Tx, input: SinkInput) => Promise<string | null>;
// These have no review queue of their own: without a sink there is nowhere for an answer to go, so no model is called.
const NEEDS_SINK: ReadonlySet<TaskName> = new Set(["interpret"]);
// No request starts after this. With the longest model timeout it stays inside the ten minutes after which a task is taken over.
const DEADLINE_MS = 5 * 60_000;

export async function enqueue(tx: Tx, task: QueueTask, receiptId: string, correlationId: string, generation = 0): Promise<string | null> {
  return rows<{ id: string }>(await tx.query(
    `INSERT INTO app.ai_task (tenant_id, task, receipt_id, correlation_id, generation) VALUES (app.current_tenant(), $1, $2, $3, $4)
     ON CONFLICT (tenant_id, task, receipt_id, generation) DO NOTHING RETURNING id`, [task, receiptId, correlationId, generation]))[0]?.id ?? null;
}

/** Asks for a task once per message. One that failed for a passing reason may be asked for again; null otherwise. */
export async function request(tx: Tx, task: QueueTask, receiptId: string, correlationId: string): Promise<string | null> {
  const first = await enqueue(tx, task, receiptId, correlationId); // the database checks the permission, conflict or not
  if (first) return first;
  const last = rows<{ generation: number; status: string; outcome: string | null }>(await tx.query(
    "SELECT generation, status, outcome FROM app.ai_task WHERE task = $1 AND receipt_id = $2 ORDER BY generation DESC LIMIT 1",
    [task, receiptId]))[0];
  const again = last?.status === "failed" && passing(last.outcome ?? "")
    || last?.status === "denied" && last.outcome === "cancelled"; // a person took it back before it started
  if (!last || !again) return null;
  return enqueue(tx, task, receiptId, correlationId, last.generation + 1); // two asking at once make one
}

/** Processes a message again. An unfinished task is returned as it is; otherwise the next generation is queued. */
export async function requestAgain(tx: Tx, task: QueueTask, receiptId: string, correlationId: string): Promise<string> {
  const latest = async () => rows<{ id: string; generation: number; status: string }>(await tx.query(
    "SELECT id, generation, status FROM app.ai_task WHERE task = $1 AND receipt_id = $2 ORDER BY generation DESC LIMIT 1",
    [task, receiptId]))[0];
  await tx.query("SELECT app.require('ai.use')"); // the early return below would otherwise skip the database's check
  const last = await latest();
  if (last && ["queued", "running", "paused"].includes(last.status)) return last.id;
  return await enqueue(tx, task, receiptId, correlationId, last ? last.generation + 1 : 0)
    ?? (await latest())!.id; // somebody else asked at the same moment
}

interface Plan {
  id: string; task: TaskName; receiptId: string; system: string; input: string; raw: string; models: ModelRecord[];
  sent: string; spans: Span[]; references: Reference[]; generation: number; correlationId: string; promptVersion: number; routeVersion: number;
  media?: Media[];
  sources?: string[];       // the messages of a summary: M1 is the first
  cacheKey?: string;        // set only when the workspace keeps answers
}

const finish = (tx: Tx, id: string, status: "succeeded" | "failed" | "denied", outcome: string) =>
  tx.query("UPDATE app.ai_task SET status = $2, outcome = $3, finished_at = now() WHERE id = $1 AND status = 'running'", [id, status, outcome]);

async function prepare(deps: Deps, tx: Tx): Promise<Plan | { agent: Omit<AgentRun, "ask"> } | "idle" | "done"> {
  // A task left 'running' by a stopped process is taken up again after ten minutes.
  const t = rows<{ id: string; task: QueueTask; receiptId: string; generation: number; correlationId: string; requestedBy: string | null }>(await tx.query(
    `UPDATE app.ai_task SET status = 'running', started_at = now() WHERE id = (
       SELECT id FROM app.ai_task WHERE status = 'queued' OR (status = 'running' AND started_at < now() - interval '10 minutes')
       ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING id, task, receipt_id AS "receiptId", generation, correlation_id AS "correlationId", requested_by AS "requestedBy"`))[0];
  if (!t) return "idle";
  const ended = async (outcome: string) => {
    if (t.task === "agent_reply") await deps.agentEnded?.(tx, { taskId: t.id, correlationId: t.correlationId, outcome });
  };
  const deny = async (outcome: string) => {
    await finish(tx, t.id, "denied", outcome);
    await ended(outcome);
    deps.log("ai.task_denied", { code: outcome });
    return "done" as const;
  };

  const policy = rows<TenantPolicy>(await tx.query(POLICY))[0];
  if (!policy?.enabled) return deny("ai_disabled");
  if (t.task !== "agent_reply" && NEEDS_SINK.has(t.task) && !deps.sinks?.[t.task]) return deny("no_sink");
  // An earlier run of this task sent a request the provider may bill. It is never sent again without a person asking: the
  // task ends here, and an attempt left without an outcome is recorded as unknown, keeping its whole reservation.
  const sent = rows<{ unknown: boolean }>(await tx.query(
    `SELECT outcome IS NULL OR outcome IN ('timeout', 'unavailable', 'malformed_response') AS unknown
     FROM app.ai_attempt WHERE task_id = $1 AND (outcome IS NULL OR cost_micros > 0)
       -- what was settled before a person paused and resumed the task was not lost: it was set aside on purpose
       AND started_at > coalesce((SELECT resumed_at FROM app.ai_task WHERE id = $1), '-infinity')`, [t.id]));
  if (sent.length > 0) {
    await tx.query(
      `UPDATE app.ai_attempt SET outcome = 'submission_unknown', cost_micros = reserved_micros, estimated = true, finished_at = now()
       WHERE task_id = $1 AND outcome IS NULL`, [t.id]);
    const outcome = sent.some((a) => a.unknown) ? "submission_unknown" : "answer_lost";
    await finish(tx, t.id, "failed", outcome);
    await ended(outcome);
    deps.log("ai.task_failed", { code: outcome });
    return "done";
  }
  if (t.task === "conversation_summary") {
    if (!policy.conversationSummaries) return deny("summaries_off");
    const sources = rows<{ id: string }>(await tx.query(
      "SELECT receipt_id AS id FROM app.ai_summary_source WHERE task_id = $1 ORDER BY position", [t.id])).map((s) => s.id);
    if (sources.length === 0) return deny("no_content");
    const contents: string[] = [];
    for (const id of sources) {
      const text = await deps.content(id);
      if (text === null) return deny("no_content"); // a summary of part of what was asked for would mislead
      contents.push(text);
    }
    const found = contents.map(redact);
    const input = withMessages(found.map((f) => f.text));
    const raw = contents.join("\n");
    const chosen = await choose(deps, tx, t.id, t.task, policy, raw, [...new Set(found.flatMap((f) => f.found))], input);
    if (typeof chosen === "string") return deny(chosen);
    return { id: t.id, task: t.task, receiptId: t.receiptId, input, raw, sent: input, spans: [], references: [], sources,
      generation: t.generation, correlationId: t.correlationId, ...chosen };
  }
  if (t.task === "translate") {
    const asked = rows<{ language: string; draft: string | null }>(await tx.query(
      `SELECT target_language AS language, source_text AS draft FROM app.ai_translation_request WHERE task_id = $1`, [t.id]))[0];
    const original = asked?.draft ?? (asked ? await deps.content(t.receiptId) : null);
    if (!asked || original === null) return deny("no_content");
    const found = redact(original);
    const input = `${frame(found.text)}\nTranslate into: ${asked.language}`;
    const chosen = await choose(deps, tx, t.id, t.task, policy, original, found.found, input);
    if (typeof chosen === "string") return deny(chosen);
    return { id: t.id, task: t.task, receiptId: t.receiptId, input, raw: original, sent: found.text, spans: found.spans, references: [],
      generation: t.generation, correlationId: t.correlationId, ...chosen };
  }
  const content = await deps.content(t.receiptId);
  if (content === null) return deny("no_content");
  if (t.task === "agent_reply") {
    if (!deps.agent) return deny("no_sink");
    // Tools act with the requester's permissions, so a task nobody asked for has none.
    if (!t.requestedBy) return deny("no_requester");
    return { agent: { taskId: t.id, receiptId: t.receiptId, requestedBy: t.requestedBy, correlationId: t.correlationId, content } };
  }

  const found = redact(content);
  const references = NEEDS_REFERENCES.has(t.task) ? await deps.references?.[t.task]?.(tx, found.text) ?? [] : [];
  if (NEEDS_REFERENCES.has(t.task) && references.length === 0) return deny("no_source");
  const media = policy.mediaInput && deps.media && TAKES_MEDIA.has(t.task) ? await deps.media(t.receiptId) : [];
  const refused = mediaProblem(media);
  if (refused) return deny(refused);
  const input = (references.length ? withPassages(found.text, references) : frame(found.text)) + (media.length ? ATTACHED : "");
  const chosen = await choose(deps, tx, t.id, t.task, policy, content, found.found, input, media);
  if (typeof chosen === "string") return deny(chosen);
  return { id: t.id, task: t.task, receiptId: t.receiptId, input, raw: content, sent: found.text, spans: found.spans, references,
    generation: t.generation, correlationId: t.correlationId, ...chosen, ...(media.length ? { media } : {}),
    ...(policy.responseCache && CACHEABLE.has(t.task)
      ? { cacheKey: createHash("sha256").update(input).update("\0").update(mediaDigest(media)).digest("hex") } : {}) };
}

const POLICY = `SELECT enabled, providers, max_classification AS "maxClassification", max_retention_days AS "maxRetentionDays", regions,
     media_input AS "mediaInput", response_cache AS "responseCache", conversation_summaries AS "conversationSummaries"
     FROM app.ai_policy`;

/** The route and the models that may take this request, recorded on the task; or why there are none. */
async function choose(deps: Deps, tx: Tx, taskId: string, name: TaskName, policy: TenantPolicy, raw: string, found: string[], input: string,
  media: readonly Media[] = []):
  Promise<Pick<Plan, "system" | "models" | "promptVersion" | "routeVersion"> | "no_route" | "no_eligible_model"> {
  const route = rows<{ version: number; promptVersion: number; models: string[]; system: string }>(await tx.query(
    `SELECT r.version, r.prompt_version AS "promptVersion", r.models, p.system FROM ai.route r
     JOIN ai.prompt p ON p.task = r.task AND p.version = r.prompt_version WHERE r.task = $1 ORDER BY r.version DESC LIMIT 1`, [name]))[0];
  if (!route) return "no_route";
  // Nothing can be redacted from a picture or a recording, so it is treated as the most sensitive kind of data.
  const classification = media.length ? "sensitive" : classify(raw, found);
  const needed = mediaCapabilities(media);
  const records = rows<ModelRecord>(await tx.query(
    `SELECT m.id, m.provider, m.model_id AS "modelId", m.state, m.capabilities, m.max_output_tokens AS "maxOutputTokens",
            m.timeout_ms AS "timeoutMs", m.input_micros_per_mtok::float8 AS "inputPrice", m.output_micros_per_mtok::float8 AS "outputPrice",
            m.retention_days AS "retentionDays", m.region, m.max_classification AS "maxClassification",
            (SELECT v.state FROM ai.provider v WHERE v.id = m.provider) AS "providerState", m.max_input_tokens AS "maxInputTokens",
            coalesce((SELECT e.passed FROM ai.evaluation e WHERE e.model = m.id AND e.task = $2 AND e.prompt_version = $3
                      ORDER BY e.id DESC LIMIT 1), false) AS "evaluationPassed"
     FROM ai.model m WHERE m.id = ANY ($1) ORDER BY array_position($1, m.id)`, [route.models, name, route.promptVersion]));
  const configured = new Set(deps.providers.keys());
  const inputTokens = reservedTokens(route.system + input + JSON.stringify(TASKS[name].schema)) + mediaTokens(media);
  // the workspace's residency profile (Phase 29); the database refuses an attempt outside it as well
  const resident = rows<{ regions: string[] }>(await tx.query("SELECT ai_regions AS regions FROM app.residency()"))[0]?.regions ?? [];
  const why = records.map((m) => {
    const reasons = ineligible(m, policy, { classification, configured, inputTokens, media: needed });
    if (resident.length && !resident.includes(m.region ?? "")) reasons.push("residency" as (typeof reasons)[number]);
    // What the operator declared for the model, the adapter must also be able to send.
    if (needed.some((c) => !deps.providers.get(m.provider)?.capabilities.has(c))) reasons.push("no_media_input");
    return [m.id, reasons] as const;
  });
  // An agent task makes several calls under different routes: each attempt records its own versions, so the task's stay empty.
  // `routing` is the latest choice; the database reads its classification when the attempt is made.
  const own = name !== "agent_plan" && name !== "agent_compose";
  await tx.query("UPDATE app.ai_task SET route_version = $2, prompt_version = $3, routing = $4 WHERE id = $1",
    [taskId, own ? route.version : null, own ? route.promptVersion : null,
      JSON.stringify({ classification, redacted: found, excluded: Object.fromEntries(why), ...(needed.length ? { media: needed } : {}) })]);
  const models = records.filter((_, i) => why[i]![1].length === 0);
  if (models.length === 0) return "no_eligible_model";
  return { system: route.system, models, promptVersion: route.promptVersion, routeVersion: route.version };
}

type Tried = { response: ModelResponse } | { failed: string; next: boolean; waitMs?: number };

type Call = Pick<Plan, "id" | "task" | "system" | "input" | "models" | "routeVersion" | "promptVersion" | "media"> & { kind?: string };

async function attempt(deps: Deps, plan: Call, m: ModelRecord, signal?: AbortSignal): Promise<Tried> {
  if (signal?.aborted) return { failed: "aborted", next: false }; // nothing is reserved or sent
  const spec = TASKS[plan.task];
  const maxOutputTokens = Math.min(spec.maxOutputTokens, m.maxOutputTokens);
  // The schema is sent too, and is billed.
  const worstInput = reservedTokens(plan.system + plan.input + JSON.stringify(spec.schema)) + mediaTokens(plan.media ?? []);
  // The price comes back from the row: the database stamps what was current, and that is what the attempt is costed with.
  let id: string, price: { inputPrice: number; outputPrice: number };
  try {
    ({ id, ...price } = await deps.inTenant(async (tx) => rows<{ id: string; inputPrice: number; outputPrice: number }>(await tx.query(
      `INSERT INTO app.ai_attempt (tenant_id, task_id, model, reserved_micros, route_version, prompt_version, call_kind)
       VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6)
       RETURNING id, input_micros_per_mtok::float8 AS "inputPrice", output_micros_per_mtok::float8 AS "outputPrice"`,
      [plan.id, m.id, costMicros(worstInput, maxOutputTokens, m), plan.routeVersion, plan.promptVersion, plan.kind ?? plan.task]))[0]!));
  } catch (error) { // the database's budget, concurrency and allow-list checks
    const code = (error as { code?: string }).code;
    // A refusal on residency or sandbox grounds is an answer too: rethrown, the task stayed running and was retried for ever.
    const reason = code === "55000" ? (error as Error).message : code === "42501" ? "not_permitted" : null;
    if (!reason) throw error;
    return { failed: reason, next: reason === "model_not_allowed" || reason === "spend_limit" || reason === "not_permitted" };
  }

  const started = Date.now();
  const settle = async (outcome: string, r: { usage: ModelResponse["usage"]; requestId: string | null }, charge: boolean) => {
    const usage = r.usage ?? (charge ? { inputTokens: worstInput, outputTokens: maxOutputTokens } : { inputTokens: 0, outputTokens: 0 });
    const cost = costMicros(usage.inputTokens, usage.outputTokens, price), latency = Date.now() - started, estimated = r.usage === null && charge;
    await deps.inTenant((tx) => tx.query(
      `UPDATE app.ai_attempt SET outcome = $2, request_id = $3, input_tokens = $4, output_tokens = $5, cost_micros = $6, estimated = $7,
         latency_ms = $8, finished_at = now() WHERE id = $1 AND outcome IS NULL`, // already marked unknown: that stands
      [id, outcome, r.requestId?.slice(0, 200) ?? null, usage.inputTokens, usage.outputTokens,
        cost, estimated, latency]));
    deps.log("ai.request", { provider: m.provider, code: outcome, estimated: estimated ? "yes" : "no", input_tokens: usage.inputTokens,
      output_tokens: usage.outputTokens, cost_micros: cost, latency_ms: latency });
  };

  try {
    const response = await deps.providers.get(m.provider)!.generate({ model: m.modelId, system: plan.system, input: plan.input,
      maxOutputTokens, schema: { name: plan.task, schema: spec.schema },
      ...(plan.media ? { media: plan.media } : {}), ...(deps.streaming ? { stream: true } : {}) },
    signal ? AbortSignal.any([signal, AbortSignal.timeout(m.timeoutMs)]) : AbortSignal.timeout(m.timeoutMs));
    deps.breaker.succeeded(m.id);
    await settle(response.finish === "complete" ? "ok" : response.finish, response, true);
    return { response };
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    // After a timeout or a lost answer the provider may still bill: keep the worst case against the budget.
    await settle(error.category, { usage: null, requestId: error.requestId }, ["timeout", "unavailable", "malformed_response"].includes(error.category));
    if (signal?.aborted) return { failed: "aborted", next: false }; // we stopped waiting; that says nothing about the model
    // A probe that fails for any reason leaves it open; only lasting trouble counts towards opening it.
    if (TRANSIENT.has(error.category) && deps.breaker.failed(m.id)) deps.log("ai.breaker_opened", { provider: m.provider });
    if (!retryable(error.category)) return { failed: error.category, next: false };
    const waitMs = backoffMs(1, error.retryAfterMs);
    return { failed: error.category, next: true, ...(waitMs === null ? {} : { waitMs }) };
  }
}

/** Tries the eligible models in order, within the deadline. */
async function call(deps: Deps, plan: Call, signal?: AbortSignal): Promise<{ response: ModelResponse; model: ModelRecord } | { failed: string }> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let failed = "providers_unavailable";
  const now = deps.now ?? Date.now, started = now();

  models: for (const m of plan.models) {
    for (let tries = 1; tries <= MAX_TRIES; tries++) {
      if (signal?.aborted) { failed = "aborted"; break models; }
      if (now() - started > DEADLINE_MS) break models;
      if (!deps.breaker.allows(m.id)) continue models;
      const got = await attempt(deps, plan, m, signal);
      if ("response" in got) return { response: got.response, model: m };
      failed = got.failed;
      if (!got.next) break models;
      if (got.waitMs === undefined || tries === MAX_TRIES) continue models;
      await sleep(got.waitMs);
    }
  }
  return { failed };
}

/** One model call for an agent: same eligibility, budget, attempt records and checks as any other task. */
async function ask(deps: Deps, run: Omit<AgentRun, "ask">, name: "agent_plan" | "agent_compose", input: string,
  retrieved: string[] = [], options: AskOptions = {}): Promise<string> {
  const raw = [run.content, ...retrieved].join("\n"); // everything being disclosed, not only the message
  const chosen = await deps.inTenant(async (tx) => {
    const policy = rows<TenantPolicy>(await tx.query(POLICY))[0];
    return policy?.enabled ? choose(deps, tx, run.taskId, name, policy, raw, redact(raw).found, input) : "ai_disabled";
  });
  if (typeof chosen === "string") throw new Error(chosen);
  const got = await call(deps, { id: run.taskId, task: name, input, ...chosen, ...(options.replan ? { kind: "agent_replan" } : {}) },
    options.signal);
  if ("failed" in got) throw new Error(got.failed);
  if (got.response.finish !== "complete") throw new Error(got.response.finish);
  const checked = validate(name, got.response.text, input);
  if (!checked.ok) throw new Error(`invalid_${checked.problem}`);
  return got.response.text;
}

/** A draft an agent wrote, for a person to decide. Written by the system inside the caller's transaction. */
export async function storeAgentDraft(tx: Tx, draft: { taskId: string; receiptId: string; original: string; payload: Record<string, unknown> }) {
  const reasons = riskReasons(draft.original);
  if (draft.payload.needsHuman === true) reasons.push("model_asked");
  await tx.query(
    `INSERT INTO app.ai_proposal (tenant_id, task_id, receipt_id, kind, payload, risk, risk_reasons)
     VALUES (app.current_tenant(), $1, $2, 'agent_reply', $3, $4, $5)`,
    [draft.taskId, draft.receiptId, JSON.stringify(draft.payload), reasons.some((r) => r !== "model_asked") ? "high" : "normal", reasons]);
}

/** Runs one task for the tenant. False when there was nothing to do. */
export async function runNext(deps: Deps): Promise<boolean> {
  const plan = await deps.inTenant((tx) => prepare(deps, tx));
  if (plan === "idle") return false;
  if (plan === "done") return true;
  if ("agent" in plan) {
    const run = plan.agent;
    const result = await deps.agent!({ ...run,
      ask: (name, input, retrieved, options) => ask(deps, run, name, input, retrieved, options) });
    // Paused: the database moved the task with the run. It is not finished, and may already have been resumed.
    if (!result.ok && result.outcome === "paused") return true;
    await deps.inTenant(async (tx) => {
      await finish(tx, run.taskId, result.ok ? "succeeded" : "failed", result.outcome);
      if (!result.ok) await deps.agentEnded?.(tx, { taskId: run.taskId, correlationId: run.correlationId, outcome: result.outcome });
    });
    if (!result.ok) deps.log("ai.task_failed", { code: result.outcome });
    return true;
  }

  // An answer this workspace already has for the same model, prompt and input is checked and used like a new one; nothing
  // is sent. Whether the workspace and the model may still be used was decided a moment ago, above.
  const kept = plan.cacheKey === undefined ? undefined : await deps.inTenant((tx) => cached(tx, plan));
  const got = kept ? { response: { finish: "complete" as const, text: kept.answer }, model: kept.model } : await call(deps, plan);
  if (kept) deps.log("ai.cache_hit", { provider: kept.model.provider });
  // A refusal or a bad answer is an answer. It is not sent elsewhere to find a model that will comply.
  const outcome = "failed" in got ? got.failed
    : got.response.finish === "complete" ? await conclude(deps, plan, got.model, got.response.text, !kept) : got.response.finish;
  // Too busy is not a fault of this task: it goes back to wait.
  if (outcome === "concurrency_limit") {
    await deps.inTenant((tx) => tx.query("UPDATE app.ai_task SET status = 'queued' WHERE id = $1 AND status = 'running'", [plan.id]));
    return false;
  }
  if (outcome !== DONE) {
    await deps.inTenant((tx) => finish(tx, plan.id, "failed", outcome));
    deps.log("ai.task_failed", { code: outcome });
  }
  return true;
}

const DONE = "";

/** Row security keeps this to the current workspace's own answers. */
async function cached(tx: Tx, plan: Plan): Promise<{ answer: string; model: ModelRecord } | undefined> {
  const hit = rows<{ answer: string; model: string }>(await tx.query(
    `SELECT answer, model FROM app.ai_response_cache WHERE task = $1 AND prompt_version = $2 AND input_sha256 = $3 AND model = ANY ($4)
       AND NOT app.ai_task_restricted(app.current_tenant(), $5) -- a restriction since it was kept: ask again, and be refused
     ORDER BY array_position($4, model) LIMIT 1`,
    [plan.task, plan.promptVersion, plan.cacheKey, plan.models.map((m) => m.id), plan.id]))[0];
  if (!hit) return undefined;
  await tx.query(`UPDATE app.ai_task SET routing = routing || '{"cached": true}' WHERE id = $1 AND status = 'running'`, [plan.id]);
  return { answer: hit.answer, model: plan.models.find((m) => m.id === hit.model)! };
}

async function conclude(deps: Deps, plan: Plan, model: ModelRecord, text: string, fresh: boolean): Promise<string> {
  const checked = validate(plan.task, text, plan.input);
  if (!checked.ok) return `invalid_${checked.problem}`;
  const reasons = riskReasons(plan.raw);
  const store = () => deps.inTenant(async (tx) => {
    // Another worker may have taken the task over and finished it while this one waited for the model.
    const open = rows(await tx.query("SELECT 1 FROM app.ai_task WHERE id = $1 AND status = 'running' FOR UPDATE", [plan.id]));
    if (open.length === 0) return DONE;
    // The message may have been erased while the model was working.
    if (await deps.content(plan.receiptId) === null) { await finish(tx, plan.id, "denied", "no_content"); return DONE; }
    // Kept with the answer's own transaction, so that nothing is kept for an answer that was not stored.
    const keep = async () => {
      if (!fresh || plan.cacheKey === undefined || Buffer.byteLength(text) > MAX_CACHED_BYTES) return;
      await tx.query(
        `INSERT INTO app.ai_response_cache (tenant_id, task, model, prompt_version, input_sha256, receipt_id, answer)
         VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
        [plan.task, model.id, plan.promptVersion, plan.cacheKey, plan.receiptId, text]);
    };
    if (plan.task === "conversation_summary") {
      const points = (checked.value.points as { text: string; messages: string[] }[])
        .map((p) => ({ text: p.text, receiptIds: p.messages.map((label) => plan.sources![Number(label.slice(1)) - 1]!) }));
      await tx.query(
        `INSERT INTO app.ai_summary (tenant_id, task_id, conversation_id, points, model, prompt_version)
         VALUES (app.current_tenant(), $1, $2, $3, $4, $5)`,
        [plan.id, plan.receiptId, JSON.stringify(points), model.id, plan.promptVersion]);
      await finish(tx, plan.id, "succeeded", "recorded");
      return DONE;
    }
    if (plan.task === "translate") {
      await tx.query(
        `INSERT INTO app.ai_translation (tenant_id, task_id, receipt_id, target_language, from_draft, source_language, translation,
           model, prompt_version)
         SELECT tenant_id, task_id, receipt_id, target_language, source_text IS NOT NULL, $2, $3, $4, $5
         FROM app.ai_translation_request WHERE task_id = $1`,
        [plan.id, checked.value.language, checked.value.translation, model.id, plan.promptVersion]);
      await finish(tx, plan.id, "succeeded", "recorded");
      return DONE;
    }
    const sink = deps.sinks?.[plan.task];
    if (sink) {
      const problem = await sink(tx, { taskId: plan.id, receiptId: plan.receiptId, generation: plan.generation, value: checked.value,
        sent: plan.sent, original: plan.raw, spans: plan.spans, riskReasons: reasons, model: model.id,
        promptVersion: plan.promptVersion, routeVersion: plan.routeVersion, correlationId: plan.correlationId });
      if (problem) return problem;
      await keep();
      await finish(tx, plan.id, "succeeded", "recorded");
      return DONE;
    }
    if (checked.value.needsHuman === true) reasons.push("model_asked");
    const payload = plan.task !== "cited_reply" ? checked.value : { ...checked.value,
      citations: (checked.value.citations as string[]).map((label) => {
        const { text: _, ...kept } = plan.references[Number(label.slice(1)) - 1]!;
        return { label, ...kept };
      }) };
    await tx.query(
      `INSERT INTO app.ai_proposal (tenant_id, task_id, receipt_id, kind, payload, risk, risk_reasons)
       VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6)`,
      [plan.id, plan.receiptId, plan.task, JSON.stringify(payload), reasons.some((r) => r !== "model_asked") ? "high" : "normal", reasons]);
    await keep();
    await finish(tx, plan.id, "succeeded", "proposed");
    return DONE;
  });
  try {
    return await store();
  } catch (error) {
    const { code, message } = error as { code?: string; message?: string };
    if (code === "55000" && message === "receipt: content is erased") return "no_content";
    if (code === "55000" && message === "citation: a cited document is no longer published") return "source_withdrawn";
    if (code?.startsWith("22") || code?.startsWith("23")) return "not_stored"; // the data will be refused every time
    throw error;
  }
}
