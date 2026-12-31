// A run's states and hard limits. The runtime moves a run; nothing a model writes does.
import { badArguments, eligible, type Registry, type Tool } from "./tools.ts";

export type RunState =
  | "received" | "planning" | "executing" | "composing" | "paused"
  | "completed" | "handed_off" | "failed" | "cancelled" | "timed_out" | "requires_review";

const NEXT: Record<RunState, readonly RunState[]> = {
  received: ["planning", "paused", "failed", "cancelled", "timed_out"],
  planning: ["executing", "paused", "handed_off", "failed", "cancelled", "timed_out", "requires_review"],
  executing: ["composing", "paused", "handed_off", "failed", "cancelled", "timed_out", "requires_review"],
  composing: ["completed", "paused", "handed_off", "failed", "cancelled", "timed_out", "requires_review"],
  paused: ["received", "cancelled"], // by a person; a worker that resumes it starts again from "received"
  completed: [], handed_off: [], failed: [], cancelled: [], timed_out: [], requires_review: [],
};

export const canMove = (from: RunState, to: RunState): boolean => NEXT[from].includes(to);

// System safety ceilings, not a commercial quota. One plan, at most one follow-up search plan, one draft: three model calls.
export const LIMITS = { steps: 5, durationMs: 120_000, planBytes: 4_000 } as const;

/** A published definition. It can only narrow what the code and the ceilings above allow. */
export interface Definition { tools: readonly string[]; maxSteps: number; durationMs: number }
export const DEFAULT_DEFINITION: Definition = {
  tools: ["customer.context.read", "case.history.read", "knowledge.search", "reply.propose"], maxSteps: LIMITS.steps, durationMs: LIMITS.durationMs,
};

export interface Step { tool: Tool; args: Record<string, string> }
export type PlanProblem =
  | "not_a_plan" | "too_many_steps" | "too_large" | "unknown_tool" | "not_eligible" | "bad_arguments" | "repeated_step";

/** The whole plan is checked before any of it runs. One bad step refuses the plan. */
export function validatePlan(text: string, tools: Registry, purpose: string, disabled: ReadonlySet<string>,
  definition: Definition = DEFAULT_DEFINITION):
  { ok: true; steps: Step[] } | { ok: false; problem: PlanProblem } {
  const no = (problem: PlanProblem) => ({ ok: false as const, problem });
  if (Buffer.byteLength(text) > LIMITS.planBytes) return no("too_large");
  let plan: unknown;
  try { plan = JSON.parse(text); } catch { return no("not_a_plan"); }
  const given = (plan as { steps?: unknown } | null)?.steps;
  if (!Array.isArray(given) || Object.keys(plan as object).length !== 1) return no("not_a_plan");
  if (given.length > Math.min(LIMITS.steps, definition.maxSteps)) return no("too_many_steps");
  const offered = new Set(eligible(tools, purpose, disabled).filter((t) => definition.tools.includes(t.id)).map((t) => t.id));
  const seen = new Set<string>();
  const steps: Step[] = [];
  for (const step of given as { tool?: unknown; args?: unknown }[]) {
    if (typeof step?.tool !== "string" || Object.keys(step).some((k) => k !== "tool" && k !== "args")) return no("not_a_plan");
    const tool = tools.get(step.tool);
    if (!tool) return no("unknown_tool");
    if (!offered.has(tool.id)) return no("not_eligible");
    if (badArguments(tool.input, step.args)) return no("bad_arguments");
    const args = step.args as Record<string, string>;
    const key = JSON.stringify([tool.id, ...Object.keys(tool.input).map((k) => args[k]!.trim().toLowerCase())]);
    if (seen.has(key)) return no("repeated_step");
    seen.add(key);
    steps.push({ tool, args });
  }
  return { ok: true, steps };
}
