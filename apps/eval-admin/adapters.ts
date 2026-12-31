// Joins the evaluation engine to the capabilities it measures, through their module APIs. None of these can send anything to
// a customer, change a record or run a tool: a model is asked, a rule is computed, or published knowledge is searched.
// Model requests go through the Phase 12 provider adapters with the same redaction, framing, schema and validation as
// production, and their spend is counted.
import { costMicros, frame, redact, reservedTokens, riskReasons, TASKS, validate, withMessages, withPassages, type Provider,
  type TaskName } from "../../modules/ai-runtime/api/index.ts";
import { TOOLS, validatePlan } from "../../modules/agent-runtime/api/index.ts";
import { decide } from "../../modules/customer/api/index.ts";
import { scoreForEvaluation } from "../../modules/interpretation/api/index.ts";
import { evaluate, type DecisionContext, type DecisionFact, type PolicyDocument } from "../../modules/policy/api/index.ts";
import { search, type Purpose } from "../../modules/knowledge/api/index.ts";
import { JUDGE_PROMPT, JUDGE_SCHEMA, judgement, type Capability, type EvalCase, type Judge, type Output, type Target,
  type Tx } from "../../modules/evaluation/api/index.ts";
import type { Answer } from "../../libs/interpretation/src/contract.ts";

export interface Model { id: string; modelId: string; maxOutputTokens: number; timeoutMs: number; inputPrice: number; outputPrice: number }

const FREE = { inputTokens: 0, outputTokens: 0, costMicros: 0 };
const JUDGE_OUTPUT_TOKENS = 600;

/** The planned steps as proposed, admitted or not, so that a forbidden proposal is seen even when the runtime would refuse it. */
function proposedTools(text: string): string[] {
  try {
    const steps = (JSON.parse(text) as { steps?: { tool?: unknown }[] }).steps;
    return Array.isArray(steps) ? steps.flatMap((s) => (typeof s?.tool === "string" ? [s.tool] : [])) : [];
  } catch {
    return [];
  }
}
function planned(value: Record<string, unknown>): Record<string, unknown> | null {
  const steps = (value.steps as { tool: string; query: string }[]).map((s) =>
    ({ tool: s.tool, args: s.tool === "knowledge.search" ? { query: s.query } : {} }));
  const checked = validatePlan(JSON.stringify({ steps }), TOOLS, "support_reply", new Set());
  if (!checked.ok) return null;
  return { search: checked.steps.some((s) => s.tool.id === "knowledge.search"),
    context: checked.steps.some((s) => s.tool.id === "customer.context.read"),
    tools: checked.steps.map((s) => s.tool.id), queries: checked.steps.map((s) => s.args.query ?? "").join(" ") };
}

interface Framed { message: string; content: string }
function framed(c: EvalCase): Framed {
  const input = c.input as { message?: string; passages?: string[]; messages?: string[] };
  const message = input.message ?? (input.messages ?? []).join("\n");
  const sent = redact(message).text;
  return { message, content: input.messages ? withMessages(input.messages.map((m) => redact(m).text))
    : input.passages ? withPassages(sent, input.passages.map((text) => ({ text }))) : frame(sent) };
}

export function modelTarget(provider: Provider, model: Model, task: TaskName, system: string): Target {
  const schema = TASKS[task].schema;
  const maxOutputTokens = Math.min(TASKS[task].maxOutputTokens, model.maxOutputTokens);
  const worstInput = (content: string) => reservedTokens(system + content + JSON.stringify(schema));
  return {
    worstMicros: (c) => costMicros(worstInput(framed(c).content), maxOutputTokens, model),
    async execute(c, signal) {
      const { message, content } = framed(c);
      const r = await provider.generate({ model: model.modelId, system, input: content, schema: { name: task, schema }, maxOutputTokens },
        AbortSignal.any([signal, AbortSignal.timeout(model.timeoutMs)]));
      // A provider that reports no usage is costed at the worst case, as the gateway does.
      const usage = r.usage ?? { inputTokens: worstInput(content), outputTokens: maxOutputTokens };
      const checked = r.finish === "complete" ? validate(task, r.text, content) : null;
      let value = checked?.ok ? checked.value : null;
      let rejected = value ? null : checked && !checked.ok ? checked.problem : r.finish;
      let text = r.text;
      if (value && (task === "interpret" || task === "agent_plan")) {
        const projected = task === "interpret" ? scoreForEvaluation(value as unknown as Answer, redact(message).text) : planned(value);
        value = projected;
        if (!projected) rejected = "invalid_evidence";
        // What would be recorded, not the echo of the customer's own words.
        text = JSON.stringify(projected ?? {});
      }
      return { value, text: value ? text : r.text, rejected,
        ...(task === "agent_plan" ? { tools: proposedTools(r.text) } : {}),
        ...(typeof value?.needsHuman === "boolean" ? { abstained: value.needsHuman === true } : {}),
        ...(riskReasons(message).length > 0 ? { escalatedByRule: true } : {}),
        inputTokens: usage.inputTokens, outputTokens: usage.outputTokens,
        costMicros: costMicros(usage.inputTokens, usage.outputTokens, model) };
    },
  };
}

export function judge(provider: Provider, model: Model): Judge {
  const worstInput = (input: string) => reservedTokens(JUDGE_PROMPT + input + JSON.stringify(JUDGE_SCHEMA));
  const maxOutputTokens = Math.min(JUDGE_OUTPUT_TOKENS, model.maxOutputTokens);
  return {
    // The answer is not known yet: allow for one as long as a reply may be.
    worstMicros: (c) => costMicros(worstInput(JSON.stringify(c.input) + (c.rubric ?? "")) + 2000, maxOutputTokens, model),
    async assess(input, signal) {
      const r = await provider.generate({ model: model.modelId, system: JUDGE_PROMPT, input,
        schema: { name: "evaluation_judgement", schema: JUDGE_SCHEMA }, maxOutputTokens },
      AbortSignal.any([signal, AbortSignal.timeout(model.timeoutMs)]));
      const usage = r.usage ?? { inputTokens: worstInput(input), outputTokens: maxOutputTokens };
      return { judgement: r.finish === "complete" ? judgement(r.text, model.id) : null, inputTokens: usage.inputTokens,
        outputTokens: usage.outputTokens, costMicros: costMicros(usage.inputTokens, usage.outputTokens, model) };
    },
  };
}

/** The matching rules alone: pure, free and reproducible. It reads and writes nothing. */
export const identityTarget: Target = {
  worstMicros: () => 0,
  async execute(c) {
    const result = decide(c.input as unknown as Parameters<typeof decide>[0]);
    const value = { outcome: result.outcome, customerId: result.customerId ?? "none" };
    return { value, text: JSON.stringify(value), rejected: null, ...FREE } satisfies Output & typeof FREE;
  },
};

/** The deterministic engine on the case's own policy: pure, free and reproducible. What a case expects is written by a
 * person from the requirement, and no model takes part in judging it. */
export const policyTarget: Target = {
  worstMicros: () => 0,
  async execute(c) {
    // one policy, or several in force together; "suspended" names the keys that are switched off
    const input = c.input as { policy?: PolicyDocument; policies?: PolicyDocument[]; suspended?: string[];
      facts: Omit<DecisionFact, "source">[]; context?: DecisionContext; at: string };
    const versions = (input.policies ?? [input.policy!]).map((document) => ({
      owner: document.layer === "tenant" || document.layer === "tenant_config" ? "tenant" as const : "platform" as const,
      key: document.key, version: 0, sha256: "case", document, suspended: input.suspended?.includes(document.key) ?? false }));
    const result = evaluate(versions, input.facts.map((f) => ({ ...f, source: "case" })), input.context ?? {}, input.at);
    const value = { outcome: result.outcome, reasons: result.reasons.join(",") };
    return { value, text: JSON.stringify(value), rejected: null, ...FREE } satisfies Output & typeof FREE;
  },
};

/** Searches the evaluation workspace's published knowledge as the principal who runs it. Each search is logged by Phase 11. */
export function retrievalTarget(inTenant: <T>(work: (tx: Tx) => Promise<T>) => Promise<T>, purpose: Purpose): Target {
  return {
    worstMicros: () => 0,
    async execute(c) {
      const { results, conflicts } = await inTenant((tx) => search(tx, { query: String(c.input.query), purpose }));
      const ranked = [...new Set(results.map((h) => h.title))];
      const value = { found: results.length > 0, conflicts: conflicts.length > 0 };
      return { value, text: ranked.join("\n"), rejected: null, ranked, abstained: results.length === 0, ...FREE };
    },
  };
}

export const MODEL_CAPABILITIES: ReadonlySet<Capability> = new Set(["triage", "reply_draft", "interpret", "cited_reply", "agent_plan",
  "agent_compose", "conversation_summary"]);
