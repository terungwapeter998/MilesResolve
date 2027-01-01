// A drawn workflow, everything that makes it unfit, and its deterministic translation into the step list Phase 17 runs.
// Nothing here runs a workflow. Simulation asks Phase 17's own state machine, which the host passes in. Pure.
import { checkFields, checkReferences, finding, isObject, NODES, type Catalog, type Finding } from "./schema.ts";

export const COMPILER_VERSION = "config-compiler-1";
export const LIMITS = { nodes: 40, edges: 60, steps: 20, tests: 50 } as const;

export interface WorkflowNode { id: string; type: string; x: number; y: number; config: Record<string, unknown> }
export interface Edge { from: string; to: string; port: "next" | "matched" | "declined" }
export interface WorkflowTest { id: string; answers: Record<string, string>; expect: Outcome }
export type Outcome = "succeeded" | "failed" | "needs_attention";
export interface Workflow { nodes: WorkflowNode[]; edges: Edge[]; start: string; tests: WorkflowTest[] }
export type Step = Record<string, unknown> & { kind: string };
export interface Compiled { steps: Step[]; nodeOf: (string | null)[] }

const ID = /^[a-z0-9_-]{1,30}$/;
const OUTCOMES: readonly string[] = ["succeeded", "failed", "needs_attention"];
const only = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every((k) => keys.includes(k));
const broken = (message: string, node?: string) => finding("structure", "malformed", message, "Draw it again or correct the file.", node ? { node } : {});

/** The shape alone. Nothing later looks at a graph that fails this. */
function shape(content: unknown): Finding[] {
  if (!isObject(content) || !only(content, ["nodes", "edges", "start", "tests"])) return [broken("A workflow has nodes, edges, start and tests.")];
  const { nodes, edges, start, tests } = content;
  if (!Array.isArray(nodes) || !Array.isArray(edges) || !Array.isArray(tests) || typeof start !== "string") {
    return [broken("A workflow has lists of nodes, edges and tests, and a start.")];
  }
  if (nodes.length === 0) return [finding("structure", "empty", "The workflow has no steps.", "Add a step.")];
  if (nodes.length > LIMITS.nodes || edges.length > LIMITS.edges || tests.length > LIMITS.tests) {
    return [finding("resource", "too_large", `At most ${LIMITS.nodes} nodes, ${LIMITS.edges} connections and ${LIMITS.tests} tests.`, "Split the workflow.")];
  }
  const found: Finding[] = [];
  const ids = new Set<string>();
  for (const n of nodes) {
    if (!isObject(n) || !only(n, ["id", "type", "x", "y", "config"]) || typeof n.id !== "string" || !ID.test(n.id) || typeof n.type !== "string"
      || !Number.isFinite(n.x) || !Number.isFinite(n.y) || !isObject(n.config)) return [broken("A node is malformed.")];
    if (ids.has(n.id)) found.push(broken(`Two nodes are called ${n.id}.`, n.id));
    ids.add(n.id);
    if (!Object.hasOwn(NODES, n.type)) {
      found.push(finding("runtime", "unsupported_node", `No runtime carries out a ${n.type.slice(0, 40)} node.`, "Use a node from the palette.", { node: n.id }));
    }
  }
  for (const e of edges) {
    if (!isObject(e) || !only(e, ["from", "to", "port"]) || typeof e.from !== "string" || typeof e.to !== "string" || typeof e.port !== "string") {
      return [...found, broken("A connection is malformed.")];
    }
    if (!ids.has(e.from) || !ids.has(e.to)) found.push(broken("A connection leads to a node that does not exist."));
  }
  if (!ids.has(start)) found.push(finding("semantic", "no_start", "The first step is not set.", "Choose the node the workflow starts at.", {}));
  const testIds = new Set<string>();
  for (const t of tests) {
    if (!isObject(t) || !only(t, ["id", "answers", "expect"]) || typeof t.id !== "string" || !ID.test(t.id) || testIds.has(t.id)
      || !isObject(t.answers) || !Object.values(t.answers).every((a) => typeof a === "string") || !OUTCOMES.includes(t.expect as string)) {
      return [...found, broken("A test needs its own id, answers per node and an expected outcome.")];
    }
    testIds.add(t.id);
  }
  return found;
}

/** Everything wrong with a workflow, and its steps when nothing is. The same content always gives the same steps. */
export function compileWorkflow(content: unknown, catalog: Catalog): { findings: Finding[]; compiled: Compiled | null } {
  const malformed = shape(content);
  if (malformed.length > 0) return { findings: malformed, compiled: null };
  const flow = content as Workflow;
  const nodes = new Map(flow.nodes.map((n) => [n.id, n]));
  const found: Finding[] = [];
  const out = new Map<string, Map<string, string>>(flow.nodes.map((n) => [n.id, new Map()]));

  for (const e of flow.edges) {
    const type = NODES[nodes.get(e.from)!.type]!;
    if (!type.ports.some((p) => p.name === e.port)) {
      found.push(finding("semantic", "invalid_edge", `${type.label} has no ${e.port} connection.`, "Remove the connection.", { node: e.from }));
    } else if (out.get(e.from)!.has(e.port)) {
      found.push(finding("semantic", "duplicate_edge", `Two connections leave the same port.`, "Keep one. Use Parallel to wait for several things.", { node: e.from }));
    } else {
      out.get(e.from)!.set(e.port, e.to);
    }
  }
  for (const n of flow.nodes) {
    const type = NODES[n.type]!;
    for (const p of type.ports) {
      if (p.required && !out.get(n.id)!.has(p.name)) {
        found.push(finding("semantic", "missing_connection", `${type.label} ${n.id} has no ${p.name} connection.`, "Connect it to a step or to End.", { node: n.id }));
      }
    }
    found.push(...checkFields(type.fields, n.config, { node: n.id }), ...checkReferences(type.fields, n.config, catalog, { node: n.id }));
    if (n.type === "parallel") {
      const tasks = Array.isArray(n.config.tasks) ? n.config.tasks : [], signals = Array.isArray(n.config.signals) ? n.config.signals : [];
      if (tasks.length + signals.length < 2 || tasks.length + signals.length > 8 || new Set(signals).size !== signals.length) {
        found.push(finding("semantic", "parallel_size", "Parallel waits for 2 to 8 different tasks and signals.", "Add or remove entries.", { node: n.id }));
      }
    }
  }

  // Cycles and reachability. A step list only jumps forward, so a loop cannot be expressed at all.
  const visit = new Map<string, "open" | "done">();
  const walk = (id: string): boolean => {
    if (visit.get(id) === "open") return true;
    if (visit.get(id) === "done") return false;
    visit.set(id, "open");
    const looped = [...out.get(id)!.values()].some(walk);
    visit.set(id, "done");
    return looped;
  };
  if (walk(flow.start)) found.push(finding("semantic", "cycle", "The workflow goes round in a loop.", "Every connection must lead onwards.", { node: flow.start }));
  for (const n of flow.nodes) {
    if (!visit.has(n.id)) found.push(finding("semantic", "unreachable", `${n.id} can never be reached.`, "Connect it or delete it.", { node: n.id }));
  }
  if (found.some((f) => f.severity === "error")) return { findings: found, compiled: null };

  const laid = layout(flow, out);
  if ("problem" in laid) return { findings: [...found, laid.problem], compiled: null };
  if (laid.steps.length === 0) return { findings: [...found, finding("semantic", "empty", "The workflow does nothing.", "Add a step before End.")], compiled: null };
  if (laid.steps.length > LIMITS.steps) {
    return { findings: [...found, finding("resource", "too_many_steps", `It needs ${laid.steps.length} steps; the engine runs at most ${LIMITS.steps}.`, "Split the workflow.")], compiled: null };
  }
  found.push(...unguarded(flow, out));
  return { findings: found, compiled: laid };
}

/**
 * Phase 17 goes to the following step unless a branch or a declined task jumps forward. So each run of "next" connections is
 * laid out as one unbroken block, blocks are ordered so that every jump points forward, and a block that is not last ends
 * with an `end` step. A node can therefore be entered by "next" from only one place; any number of jumps may reach it.
 */
function layout(flow: Workflow, out: Map<string, Map<string, string>>): Compiled | { problem: Finding } {
  const isEnd = new Set(flow.nodes.filter((n) => n.type === "end").map((n) => n.id));
  const followed = new Map<string, string>();
  for (const n of [...flow.nodes].sort((a, b) => a.id.localeCompare(b.id))) {
    const to = out.get(n.id)!.get("next");
    if (to === undefined || isEnd.has(to)) continue;
    if (followed.has(to)) {
      return { problem: finding("runtime", "cannot_join", `${to} follows both ${followed.get(to)} and ${n.id}.`,
        "A step can follow only one other step. Repeat the step on the second path, or reach it by a branch.", { node: to }) };
    }
    followed.set(to, n.id);
  }
  const chains: string[][] = [];
  const chainOf = new Map<string, number>();
  for (const head of flow.nodes.map((n) => n.id).filter((id) => !isEnd.has(id) && !followed.has(id)).sort()) {
    const chain: string[] = [];
    for (let id: string | undefined = head; id !== undefined && !isEnd.has(id); id = out.get(id)!.get("next")) {
      chainOf.set(id, chains.length);
      chain.push(id);
    }
    chains.push(chain);
  }
  const before = chains.map(() => new Set<number>());
  for (const n of flow.nodes) {
    for (const [port, to] of out.get(n.id)!) {
      if (port !== "next" && !isEnd.has(to) && chainOf.get(n.id) !== chainOf.get(to)) before[chainOf.get(to)!]!.add(chainOf.get(n.id)!);
    }
  }
  const unorderable = { problem: finding("runtime", "cannot_order", "These paths cannot be written as one forward list of steps.",
    "Simplify how the branches cross, or repeat steps on each path.") };
  const order: number[] = [];
  const placed = new Set<number>();
  if (!isEnd.has(flow.start)) {
    const first = chainOf.get(flow.start)!;
    if (before[first]!.size > 0) return unorderable;
    order.push(first);
    placed.add(first);
  }
  while (order.length < chains.length) {
    const ready = chains.findIndex((_, i) => !placed.has(i) && [...before[i]!].every((b) => placed.has(b)));
    if (ready < 0) return unorderable;
    order.push(ready);
    placed.add(ready);
  }

  const at = new Map<string, number>();
  const nodeOf: (string | null)[] = [];
  order.forEach((c, i) => {
    for (const id of chains[c]!) {
      at.set(id, nodeOf.length);
      nodeOf.push(id);
    }
    if (i < order.length - 1) nodeOf.push(null); // the end of this path
  });
  const byId = new Map(flow.nodes.map((n) => [n.id, n]));
  const target = (id: string) => (isEnd.has(id) ? nodeOf.length : at.get(id)!);
  const steps: Step[] = [];
  for (const [index, id] of nodeOf.entries()) {
    if (id === null) { steps.push({ kind: "end" }); continue; }
    const node = byId.get(id)!;
    const step: Step = { kind: node.type };
    // field order comes from the registry, so equal drawings give equal bytes
    for (const name of Object.keys(NODES[node.type]!.fields)) {
      const v = node.config[name];
      if (v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && v.length === 0)) step[name] = v;
    }
    const jump = out.get(id)!.get(node.type === "branch" ? "matched" : "declined");
    if (jump !== undefined) {
      const to = target(jump);
      if (to <= index) return unorderable;
      step[node.type === "branch" ? "to" : "onDeclined"] = to;
    }
    steps.push(step);
  }
  return { steps, nodeOf };
}

/** A warning, not a refusal: Phase 18 and the workspace's operation rules still ask for whatever approval they demand. */
function unguarded(flow: Workflow, out: Map<string, Map<string, string>>): Finding[] {
  const type = new Map(flow.nodes.map((n) => [n.id, n.type]));
  const exposed = new Set<string>();
  const seen = new Set<string>();
  const walk = (id: string) => {
    if (seen.has(id) || type.get(id) === "approval") return;
    seen.add(id);
    if (type.get(id) === "action") exposed.add(id);
    out.get(id)!.forEach(walk);
  };
  walk(flow.start);
  return [...exposed].map((node) => finding("business", "action_without_approval", `${node} can act without an approval step before it.`,
    "Add a Human approval step on every path to it, or expect two publication approvers for money and account changes.", { node }, "warning"));
}

// ---- simulation ----------------------------------------------------------------------------------------------------------------

export const ANSWERS: Readonly<Record<string, readonly string[]>> = { // the first is assumed when a test does not say
  action: ["succeeded", "denied", "failed", "unknown"], approval: ["approved", "rejected", "timeout"], task: ["done", "declined", "timeout"],
  wait: ["elapsed"], decision: ["approved", "rejected", "unsettled"], branch: ["approved", "rejected", "unsettled"],
  signal: ["received", "timeout"], event: ["received", "timeout"], parallel: ["complete", "declined", "timeout"],
};

/** Phase 17's `next`, as the host passes it. */
export type Machine = (facts: never) => { to: string; advance: boolean; code: string | null; goto?: number } | null;
export interface Trace { outcome: string; code: string | null; path: { node: string | null; step: number; state: string; code: string | null }[] }

export function simulate(compiled: Compiled, answers: Record<string, string>, machine: Machine): Trace {
  const path: Trace["path"] = [];
  let state = "running", i = 0, code: string | null = null;
  for (let turn = 0; turn < 3 * LIMITS.steps + 1; turn++) {
    if (state === "succeeded" || state === "failed") break;
    const step = compiled.steps[i];
    const node = compiled.nodeOf[i] ?? null;
    const given = step ? (node !== null && Object.hasOwn(answers, node) ? answers[node]! : ANSWERS[step.kind]?.[0]) : undefined;
    const decided = given === "approved" ? "APPROVED_BY_POLICY" : given === "rejected" ? "REJECTED_BY_POLICY" : null;
    const facts = {
      state, step, due: given === "timeout" || given === "elapsed" || given === "unsettled",
      operationState: step?.kind === "action" ? given! : null,
      approved: step?.kind === "approval" && given === "approved" ? step.approvals : 0,
      rejected: step?.kind === "approval" && given === "rejected" ? 1 : 0,
      decisionOutcome: decided, signalled: given === "received", happened: given === "received",
      taskOutcome: given === "done" || given === "declined" ? given : null,
      parallel: { complete: given === "complete", declined: given === "declined" },
    };
    const move = machine(facts as never);
    if (!move) break; // waiting on something that will not come, such as an outcome nobody knows
    if (move.advance) i = move.goto ?? i + 1;
    state = move.to;
    code = move.code;
    path.push({ node: move.advance ? node : (compiled.nodeOf[i] ?? null), step: i, state, code });
  }
  return { outcome: state, code, path };
}

/** Runs every test of a workflow. A test that names an unknown node or answer fails: it would otherwise test nothing. */
export function runTests(flow: Workflow, compiled: Compiled, machine: Machine): Finding[] {
  const type = new Map(flow.nodes.map((n) => [n.id, n.type]));
  const found: Finding[] = [];
  for (const t of flow.tests) {
    const unknown = Object.entries(t.answers).find(([node, answer]) => !ANSWERS[type.get(node) ?? ""]?.includes(answer));
    if (unknown) {
      found.push(finding("test", "test_invalid", `Test ${t.id} answers ${unknown[0]} with ${unknown[1]}, which it cannot be.`, "Correct the test."));
      continue;
    }
    const got = simulate(compiled, t.answers, machine).outcome;
    if (got !== t.expect) found.push(finding("test", "test_failed", `Test ${t.id} expected ${t.expect} and got ${got}.`, "Correct the workflow or the expectation."));
  }
  if (compiled.steps.some((s) => s.kind === "action") && flow.tests.length === 0) {
    found.push(finding("test", "test_required", "A workflow that acts externally needs at least one test.", "Add a test for the path you expect."));
  }
  return found;
}
