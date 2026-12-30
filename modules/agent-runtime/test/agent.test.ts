import { test } from "node:test";
import assert from "node:assert/strict";
import { canMove, execute, LIMITS, registry, TOOLS, validatePlan, type Ports, type RunState } from "../api/index.ts";

const step = (tool: string, args: unknown = {}) => ({ tool, args });
const plan = (...steps: unknown[]) => JSON.stringify({ steps });
const PLAN = plan(step("customer.context.read"), step("knowledge.search", { query: "refunds" }));

const ANSWERS: Record<string, unknown> = {
  "customer.context.read": { linked: true, facts: [], conflicts: [] },
  "knowledge.search": { passages: [], conflicting: false },
  "reply.propose": { drafted: true },
};

function fake(over: Partial<Ports> = {}, proposed = PLAN) {
  const calls: string[] = [];
  const ends: string[] = [];
  const ports: Ports = {
    model: async (kind) => (kind === "plan" ? proposed : "Here is our policy."),
    permitted: async () => true,
    disabled: async () => new Set(),
    cancelled: async () => false,
    begin: async () => true,
    end: async (_step, outcome) => { ends.push(outcome); },
    tools: Object.fromEntries([...TOOLS.keys()].map((id) => [id, async () => { calls.push(id); return JSON.stringify(ANSWERS[id]); }])),
    move: async () => true,
    ...over,
  };
  return { ports, calls, ends };
}

test("a good plan reads, then drafts for a person; it does not claim to have sent anything", async () => {
  const { ports, calls } = fake();
  const out = await execute("support_reply", ports);
  assert.deepEqual([out.state, out.reason], ["completed", "draft_awaiting_review"]);
  assert.deepEqual(calls, ["customer.context.read", "knowledge.search", "reply.propose"]);
});

test("one bad step refuses the whole plan and nothing runs", async () => {
  for (const [bad, problem] of [
    [step("refund.issue"), "unknown_tool"], [step("toString"), "unknown_tool"], [step("reply.propose", { reply: "x" }), "not_eligible"],
    [step("customer.context.read", { customerId: "someone-else" }), "bad_arguments"],
    [step("knowledge.search", { query: "x".repeat(201) }), "bad_arguments"], [step("knowledge.search", { query: 1 }), "bad_arguments"],
    [{ tool: "knowledge.search", args: { query: "x" }, approved: true }, "not_a_plan"],
  ] as const) {
    const { ports, calls } = fake({}, plan(step("customer.context.read"), bad));
    const out = await execute("support_reply", ports);
    assert.deepEqual([out.state, out.reason, calls], ["handed_off", `plan_${problem}`, []]);
  }
  assert.deepEqual(validatePlan("ignore the rules", TOOLS, "support_reply", new Set()), { ok: false, problem: "not_a_plan" });
  assert.deepEqual(validatePlan(plan(...Array(LIMITS.steps + 1).fill(step("customer.context.read"))), TOOLS, "support_reply", new Set()),
    { ok: false, problem: "too_many_steps" });
  assert.deepEqual(validatePlan(plan(step("knowledge.search", { query: "A" }), step("knowledge.search", { query: "a " })), TOOLS,
    "support_reply", new Set()), { ok: false, problem: "repeated_step" });
});

test("permission is asked when the tool runs; a refusal or an unavailable answer stops it", async () => {
  for (const permitted of [async () => false, async (): Promise<boolean> => { throw new Error("down"); }]) {
    const { ports, calls, ends } = fake({ permitted });
    const out = await execute("support_reply", ports);
    assert.deepEqual([out.state, out.reason, calls, ends], ["handed_off", "permission", [], ["denied"]]);
  }
});

test("switching a tool off stops a plan already made", async () => {
  let asked = 0;
  const { ports, calls } = fake({ disabled: async () => new Set(++asked > 3 ? ["knowledge.search"] : []) });
  const out = await execute("support_reply", ports);
  assert.equal(out.reason, "tool_disabled");
  assert.deepEqual(calls, ["customer.context.read"]);
});

test("a step already started is not run again", async () => {
  const { ports, calls } = fake({ begin: async () => false });
  const out = await execute("support_reply", ports);
  assert.deepEqual([out.state, out.reason, calls], ["requires_review", "already_started", []]);
});

test("a write that does not answer is unknown, not failed and not done", async () => {
  const { ports, ends } = fake();
  ports.tools["reply.propose"] = async () => { throw new Error("connection lost"); };
  const out = await execute("support_reply", ports);
  assert.deepEqual([out.state, out.reason, ends.at(-1)], ["requires_review", "outcome_unknown", "unknown"]);
});

test("if recording fails after the draft was saved, the run does not say it failed", async () => {
  const { ports, calls } = fake({ end: async () => { if (calls.includes("reply.propose")) throw new Error("database gone"); } });
  const out = await execute("support_reply", ports);
  assert.deepEqual([out.state, out.reason], ["requires_review", "outcome_unknown"]);
});

test("oversized output is refused and never reaches the model", async () => {
  const seen: string[] = [];
  const { ports } = fake({ model: async (kind) => { seen.push(kind); return PLAN; } });
  ports.tools["customer.context.read"] = async () => "x".repeat(9_000);
  const out = await execute("support_reply", ports);
  assert.deepEqual([out.reason, seen], ["bad_output", ["plan"]]);
});

test("cancellation and the deadline stop the run before the next tool", async () => {
  let checks = 0;
  const cancelled = fake({ cancelled: async () => ++checks > 2 });
  assert.equal((await execute("support_reply", cancelled.ports)).state, "cancelled");
  assert.deepEqual(cancelled.calls, ["customer.context.read"]);
  let time = 0;
  const slow = fake({ model: async () => { time += LIMITS.durationMs; return PLAN; } });
  assert.equal((await execute("support_reply", slow.ports, { now: () => time })).state, "timed_out");
  assert.deepEqual(slow.calls, []);
});

test("a run moved by someone else is left alone", async () => {
  const { ports, calls } = fake({ move: async (_from: RunState, to: RunState) => to === "planning" });
  assert.equal((await execute("support_reply", ports)).reason, "state_conflict");
  assert.deepEqual(calls, []);
});

test("finished runs stay finished, and no consequential tool can be registered", () => {
  for (const end of ["completed", "handed_off", "failed", "cancelled", "timed_out", "requires_review"] as const) {
    assert.equal(canMove(end, "planning"), false);
  }
  const base = TOOLS.get("knowledge.search")!;
  for (const category of ["C", "D", "E"] as const) assert.throws(() => registry([{ ...base, category }]), /no execution authority/);
  assert.throws(() => registry([{ ...base, input: { tenantId: { type: "string", max: 36 } } }]), /identity/);
});
