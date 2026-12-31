// Plan, check the whole plan, run it, then draft. The model chooses tools before it has read any tool result. A search that
// finds nothing allows one more plan, made from the message and the model's own earlier queries: still nothing retrieved,
// so nothing retrieved can add a call. Every tool goes through `invoke`; there is no other way to reach an adapter.
import { badArguments, eligible, TOOLS, type Registry, type Tool } from "../domain/tools.ts";
import { canMove, DEFAULT_DEFINITION, LIMITS, validatePlan, type Definition, type RunState, type Step } from "../domain/run.ts";

export interface Result { tool: string; output: string }

export interface Ports {
  /** Through the Phase 12 gateway. Throws if it cannot answer; never retried here. */
  model(kind: "plan" | "replan" | "compose",
    input: { offered: Pick<Tool, "id" | "description" | "input">[]; results: Result[]; emptyQueries?: string[] },
    signal: AbortSignal): Promise<string>;
  /** Asks the authoritative boundary about the person who asked, now. Anything but true refuses. */
  permitted(permission: string): Promise<boolean>;
  /** Tools switched off. Read before every use, so switching one off stops a plan already made. */
  disabled(): Promise<ReadonlySet<string>>;
  cancelled(): Promise<boolean>;
  /** True when a person asked the run to pause. Read between steps only: a call in progress is not interrupted. */
  paused?(): Promise<boolean>;
  /** Records the intent before the tool runs. False: this step was already started, so it is not run again. */
  begin(step: number, tool: Tool, args: Record<string, string>): Promise<boolean>;
  end(step: number, outcome: "succeeded" | "denied" | "failed" | "unknown", reason?: string): Promise<void>;
  /** The adapters. Identity and subject come from the run, held by whoever builds these. */
  tools: Record<string, (args: Record<string, string>, signal: AbortSignal) => Promise<string>>;
  /** Persists the state. Returns false if another worker or a person moved the run first. */
  move(from: RunState, to: RunState, reason?: string): Promise<boolean>;
}

export interface Outcome { state: RunState; reason: string; completed: string[] }

const CANCEL_CHECK_MS = 2_000; // how often a model call in progress is checked for a request to stop

const foundNothing = (output: string) => (JSON.parse(output) as { passages: string[] }).passages.length === 0;
const sameCall = (s: Step) => JSON.stringify([s.tool.id, ...Object.keys(s.tool.input).map((k) => s.args[k]!.trim().toLowerCase())]);

function shaped(tool: Tool, output: string): boolean {
  try { return tool.output(JSON.parse(output)); } catch { return false; }
}

export async function execute(purpose: string, ports: Ports,
  deps: { tools?: Registry; now?: () => number; definition?: Definition } = {}): Promise<Outcome> {
  const definition = deps.definition ?? DEFAULT_DEFINITION;
  const registry = deps.tools ?? TOOLS;
  const now = deps.now ?? Date.now;
  const deadline = now() + Math.min(LIMITS.durationMs, definition.durationMs);
  const completed: string[] = [];
  let state: RunState = "received";
  let wrote = false; // a tool that changes something has been started
  const stop = new AbortController();

  const move = async (to: RunState, reason = ""): Promise<boolean> => {
    if (!canMove(state, to) || !(await ports.move(state, to, reason))) return false;
    state = to;
    return true;
  };
  const finish = async (to: RunState, reason: string): Promise<Outcome> =>
    (await move(to, reason)) ? { state: to, reason, completed } : { state, reason: "state_conflict", completed };
  const halted = async (): Promise<Outcome | null> =>
    now() >= deadline ? finish("timed_out", "deadline")
      : (await ports.cancelled()) ? finish("cancelled", "cancelled") : null;
  /** Stops here if a person asked for a pause. Not asked once there is a reply: that draft is kept, not thrown away. */
  const held = async (): Promise<Outcome | null> => (await ports.paused?.()) ? finish("paused", "paused") : null;

  /** One model call. The signal aborts at the run's deadline, or soon after a person asks the run to stop. */
  const think = async (kind: "plan" | "replan" | "compose", input: Parameters<Ports["model"]>[1]): Promise<string> => {
    const cancel = new AbortController();
    const watch = setInterval(() => {
      ports.cancelled().then((yes) => { if (yes) cancel.abort(); }, () => {}); // checked again between steps
    }, CANCEL_CHECK_MS);
    try {
      return await ports.model(kind, input, AbortSignal.any([cancel.signal, AbortSignal.timeout(Math.max(1, deadline - now()))]));
    } finally {
      clearInterval(watch);
    }
  };

  /** The broker. Returns the output, or why the run must stop. */
  const invoke = async (index: number, { tool, args }: Step): Promise<{ output: string } | { stop: RunState; reason: string }> => {
    if (badArguments(tool.input, args)) return { stop: "failed", reason: "bad_arguments" };
    if (!definition.tools.includes(tool.id)) return { stop: "handed_off", reason: "tool_disabled" };
    if ((await ports.disabled()).has(tool.id)) return { stop: "handed_off", reason: "tool_disabled" };
    if (!Object.hasOwn(ports.tools, tool.id)) return { stop: "failed", reason: "no_adapter" };
    let allowed = false;
    try {
      allowed = (await ports.permitted(tool.permission)) === true
        && (tool.alsoRequires === undefined || (await ports.permitted(tool.alsoRequires)) === true);
    } catch { allowed = false; /* unavailable is not allowed */ }
    if (!(await ports.begin(index, tool, args))) {
      // Refused because a person asked to stop is not the same as the step having run before.
      return (await ports.cancelled()) ? { stop: "cancelled", reason: "cancelled" } : { stop: "requires_review", reason: "already_started" };
    }
    if (!allowed) {
      await ports.end(index, "denied", "permission");
      return { stop: "handed_off", reason: "permission" };
    }
    if (tool.category !== "A") wrote = true;
    const signal = AbortSignal.any([stop.signal, AbortSignal.timeout(Math.max(1, Math.min(tool.timeoutMs, deadline - now())))]);
    let output: unknown;
    try {
      output = await Promise.race([ports.tools[tool.id]!(args, signal), new Promise<never>((_, reject) => {
        const fail = () => reject(new Error("timeout"));
        if (signal.aborted) fail(); else signal.addEventListener("abort", fail, { once: true });
      })]);
    } catch {
      // A read that failed changed nothing. A write that did not answer may have happened.
      const uncertain = tool.category !== "A";
      await ports.end(index, uncertain ? "unknown" : "failed");
      return uncertain ? { stop: "requires_review", reason: "outcome_unknown" } : { stop: "handed_off", reason: "tool_failed" };
    }
    if (typeof output !== "string" || Buffer.byteLength(output) > tool.maxOutputBytes || !shaped(tool, output)) {
      await ports.end(index, tool.category === "A" ? "failed" : "unknown", "bad_output");
      return { stop: tool.category === "A" ? "handed_off" : "requires_review", reason: "bad_output" };
    }
    await ports.end(index, "succeeded");
    completed.push(tool.id);
    return { output };
  };

  try {
    if (!(await move("planning"))) return { state, reason: "state_conflict", completed };
    const early = await halted() ?? await held();
    if (early) return early;
    const offered = eligible(registry, purpose, await ports.disabled()).filter((t) => definition.tools.includes(t.id))
      .map(({ id, description, input }) => ({ id, description, input }));
    if (offered.length === 0) return await finish("handed_off", "no_eligible_tool");
    const proposed = await think("plan", { offered, results: [] });
    const plan = validatePlan(proposed, registry, purpose, await ports.disabled(), definition);
    if (!plan.ok) return await finish("handed_off", `plan_${plan.problem}`);

    if (!(await move("executing"))) return { state, reason: "state_conflict", completed };
    const results: Result[] = [];
    const steps = [...plan.steps];
    const emptyQueries: string[] = [];
    let replanned = false;
    for (let index = 0; index < steps.length; index++) {
      const step = steps[index]!;
      const halt = await halted() ?? await held();
      if (halt) return halt;
      const done = await invoke(index, step);
      if ("stop" in done) return await finish(done.stop, done.reason);
      results.push({ tool: step.tool.id, output: done.output });
      if (step.tool.id === "knowledge.search" && foundNothing(done.output)) emptyQueries.push(step.args.query!);

      const room = Math.min(LIMITS.steps, definition.maxSteps) - steps.length;
      if (index === steps.length - 1 && !replanned && emptyQueries.length > 0 && room > 0) {
        replanned = true;
        const search = offered.filter((t) => t.id === "knowledge.search");
        if (search.length === 0) continue;
        const before = await halted();
        if (before) return before;
        let followUp: string;
        try {
          followUp = await think("replan", { offered: search, results: [], emptyQueries });
        } catch { // only a second search is lost: the draft is made from what there is
          const stopped = await halted();
          if (stopped) return stopped;
          continue;
        }
        const again = validatePlan(followUp, registry, purpose, await ports.disabled(), definition);
        if (!again.ok) continue; // a bad follow-up plan adds nothing; the draft is made from what there is
        const done_ = new Set(steps.map(sameCall));
        steps.push(...again.steps.filter((s) => s.tool.id === "knowledge.search" && !done_.has(sameCall(s))).slice(0, room));
      }
    }

    if (!(await move("composing"))) return { state, reason: "state_conflict", completed };
    const halt = await halted() ?? await held();
    if (halt) return halt;
    const reply = await think("compose", { offered: [], results });
    if (reply.trim() === "") return await finish("handed_off", "no_reply");
    const late = await halted();
    if (late) return late;
    const draft = registry.get("reply.propose");
    if (!draft) return await finish("handed_off", "tool_disabled");
    const saved = await invoke(steps.length, { tool: draft, args: { reply } });
    if ("stop" in saved) return await finish(saved.stop, saved.reason);
    return await finish("completed", "draft_awaiting_review"); // drafted, not sent and not resolved
  } catch {
    stop.abort();
    // A call that was aborted on purpose is a cancellation or a timeout, not a fault.
    if (!wrote) {
      try {
        const stopped = await halted();
        if (stopped) return stopped;
      } catch { /* the flag cannot be read: fall through */ }
    }
    // Never the error text: it can quote what was read. After a write began, "failed" would claim nothing was written.
    return await finish(wrote ? "requires_review" : "failed", wrote ? "outcome_unknown" : "runtime_error");
  }
}
