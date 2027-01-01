// Phase 23, without a database: the compiler against Phase 17's real state machine, generated policies against Phase 15's
// real validator and test runner, and hostile documents. Scenario ids (C-nn) are those of the adversarial catalogue.
import { test } from "node:test";
import assert from "node:assert/strict";
import { compilePolicy, compileSla, compileWorkflow, runTests, semanticDiff, simulate, TEMPLATES, PLATFORM_AUTO_APPROVE_CEILING_MINOR,
  type Catalog, type Workflow } from "../../modules/configuration/api/index.ts";
import { next } from "../../modules/workflow/api/index.ts";
import { documentProblems, runPolicyTests } from "../../modules/policy/api/index.ts";

const catalog: Catalog = {
  operations: [{ operation: "refund.request", active: true }, { operation: "order.cancel", active: false }, { operation: "return.create", active: true }],
  decisionTypes: ["refund.eligibility"], eventTypes: ["workflow.run_finished"],
};
const node = (id: string, type: string, config: Record<string, unknown> = {}) => ({ id, type, x: 0, y: 0, config });
const edge = (from: string, to: string, port = "next") => ({ from, to, port });
const wait = (id: string) => node(id, "wait", { minutes: 5 });
const flow = (nodes: unknown[], edges: unknown[], start = "a", tests: unknown[] = []) => ({ nodes, edges, start, tests });
const codes = (content: unknown, c = catalog) => compileWorkflow(content, c).findings.filter((f) => f.severity === "error").map((f) => f.code);
const steps = (content: unknown) => compileWorkflow(content, catalog).compiled!.steps;

const refund = () => flow(
  [node("gate", "branch", { decisionType: "refund.eligibility", when: "rejected", timeoutMinutes: 60 }),
    node("ok", "approval", { approvals: 1, expiresMinutes: 60 }), node("pay", "action", { operation: "refund.request" }),
    node("done", "end"), node("tell", "task", { title: "Explain the refusal", timeoutMinutes: 60, onTimeout: "fail" })],
  [edge("gate", "ok"), edge("gate", "tell", "matched"), edge("ok", "pay"), edge("pay", "done"), edge("tell", "done")], "gate");

test("a branch compiles to forward jumps, with an end between the paths", () => {
  assert.deepEqual(steps(refund()), [
    { kind: "branch", decisionType: "refund.eligibility", when: "rejected", timeoutMinutes: 60, to: 4 },
    { kind: "approval", approvals: 1, expiresMinutes: 60 },
    { kind: "action", operation: "refund.request" },
    { kind: "end" },
    { kind: "task", title: "Explain the refusal", timeoutMinutes: 60, onTimeout: "fail" }]);
});

test("the same drawing gives the same bytes, whatever the order or position of its parts", () => {
  const a = refund(), b = refund();
  b.nodes.reverse();
  b.edges.reverse();
  (b.nodes[0] as { x: number }).x = 900;
  assert.equal(JSON.stringify(steps(a)), JSON.stringify(steps(b)));
});

test("Phase 17's own state machine takes each path of the compiled steps", () => {
  const compiled = compileWorkflow(refund(), catalog).compiled!;
  const visited = (answers: Record<string, string>) => {
    const t = simulate(compiled, answers, next);
    return [t.outcome, t.code, [...new Set(t.path.map((p) => p.node).filter(Boolean))]];
  };
  assert.deepEqual(visited({}), ["succeeded", null, ["gate", "ok", "pay"]]);
  assert.deepEqual(visited({ gate: "rejected" }), ["succeeded", null, ["gate", "tell"]]);
  assert.deepEqual(visited({ gate: "unsettled" }), ["failed", "decision_timeout", ["gate"]]);
  assert.equal(simulate(compiled, { ok: "rejected" }, next).code, "step_rejected");
  assert.equal(simulate(compiled, { ok: "timeout" }, next).code, "approval_expired");
  assert.equal(simulate(compiled, { pay: "denied" }, next).code, "action_denied");
  assert.equal(simulate(compiled, { pay: "unknown" }, next).outcome, "needs_attention"); // never called a success
});

test("C-01..C-08 broken graphs are refused", () => {
  assert.deepEqual(codes(flow([wait("a"), wait("b")], [edge("a", "b"), edge("b", "a")])), ["cycle"]);            // C-01 loop
  assert.ok(codes(flow([wait("a")], [edge("a", "a")])).includes("cycle"));                                          // C-02 self loop
  assert.ok(codes(flow([wait("a"), wait("b"), node("e", "end")], [edge("a", "e"), edge("b", "e")])).includes("unreachable")); // C-03
  assert.ok(codes(flow([wait("a")], [])).includes("missing_connection"));                                           // C-04
  assert.ok(codes(flow([wait("a"), node("e", "end")], [edge("a", "e"), edge("a", "e")])).includes("duplicate_edge")); // C-05
  assert.ok(codes(flow([wait("a"), node("e", "end")], [edge("a", "e"), edge("a", "e", "matched")])).includes("invalid_edge")); // C-06
  assert.ok(codes(flow([wait("a")], [edge("a", "ghost")])).includes("malformed"));                                  // C-07
  assert.ok(codes(flow([node("e", "end")], [], "e")).includes("empty"));                                            // C-08
});

test("C-09..C-14 nothing runs that no runtime carries out, and no code gets in", () => {
  const one = (n: unknown) => codes(flow([n, node("e", "end")], [edge("a", "e")]));
  assert.ok(one(node("a", "script", { code: "process.exit()" })).includes("unsupported_node"));                     // C-09
  assert.ok(one(node("a", "constructor")).includes("unsupported_node"));                                            // C-10 prototype name
  assert.ok(one(node("a", "wait", { minutes: 5, run: "rm -rf /" })).includes("unknown_field"));                     // C-11
  assert.ok(one(node("a", "wait", { minutes: "5; DROP TABLE x" })).includes("invalid_field"));                      // C-12
  assert.ok(one(node("a", "signal", { signal: "${env.SECRET}", timeoutMinutes: 5, onTimeout: "fail" })).includes("invalid_field")); // C-13
  assert.ok(codes({ ...flow([wait("a")], []), script: "x" }).includes("malformed"));                                // C-14
});

test("C-15..C-20 references are checked against what exists, not what the document claims", () => {
  const act = (operation: string) => codes(flow([node("a", "action", { operation }), node("e", "end")], [edge("a", "e")]));
  assert.ok(act("payments.drain").includes("unknown_operation"));                                                   // C-15
  assert.ok(act("order.cancel").includes("operation_disabled"));                                                    // C-16 revoked
  const gate = codes(flow([node("a", "decision", { decisionType: "made.up", timeoutMinutes: 5 }), node("e", "end")], [edge("a", "e")]));
  assert.ok(gate.includes("no_published_policy"));                                                                  // C-17
  const ev = codes(flow([node("a", "event", { eventType: "bank.paid", timeoutMinutes: 5, onTimeout: "continue" }), node("e", "end")], [edge("a", "e")]));
  assert.ok(ev.includes("unknown_event"));                                                                          // C-18
  assert.ok(codes(flow([node("a", "approval", { approvals: 0, expiresMinutes: 5 }), node("e", "end")], [edge("a", "e")])).includes("invalid_field")); // C-19
  assert.ok(codes(flow([node("a", "parallel", { tasks: ["only one"], timeoutMinutes: 5, onTimeout: "fail" }), node("e", "end")], [edge("a", "e")])).includes("parallel_size")); // C-20
});

test("C-21..C-25 size and layout limits hold", () => {
  const chain = (n: number) => flow([...Array.from({ length: n }, (_, i) => wait(`n${i + 10}`)), node("e", "end")],
    Array.from({ length: n }, (_, i) => edge(`n${i + 10}`, i === n - 1 ? "e" : `n${i + 11}`)), "n10");
  assert.equal(steps(chain(20)).length, 20);
  assert.ok(codes(chain(21)).includes("too_many_steps"));                                                           // C-21
  assert.ok(codes(chain(40)).includes("too_large"));                                                                // C-22
  assert.ok(codes(flow(Array.from({ length: 41 }, (_, i) => wait(`n${i}`)), [])).includes("too_large"));            // C-23
  const join = flow([node("a", "branch", { decisionType: "refund.eligibility", when: "rejected", timeoutMinutes: 5 }), wait("b"), wait("c"),
    wait("d"), node("e", "end")], [edge("a", "b"), edge("a", "c", "matched"), edge("b", "d"), edge("c", "d"), edge("d", "e")]);
  assert.ok(codes(join).includes("cannot_join"));                                                                   // C-24
  const tests = Array.from({ length: 51 }, (_, i) => ({ id: `t${i}`, answers: {}, expect: "succeeded" }));
  assert.ok(codes(flow([wait("a"), node("e", "end")], [edge("a", "e")], "a", tests)).includes("too_large"));        // C-25
});

test("a join reached only by jumps is allowed", () => {
  const t = (id: string) => node(id, "task", { title: `Task ${id}`, timeoutMinutes: 5, onTimeout: "fail" });
  const content = flow([t("a"), t("b"), t("z"), node("e", "end")],
    [edge("a", "b"), edge("a", "z", "declined"), edge("b", "z", "declined"), edge("b", "e"), edge("z", "e")]);
  const s = steps(content);
  assert.deepEqual([s[0]!.onDeclined, s[1]!.onDeclined, s[2]!.kind], [3, 3, "end"]);
});

test("C-26..C-30 tests in a workflow cannot be hollow", () => {
  const found = (answers: Record<string, string>, expect = "succeeded") => {
    const content = refund() as unknown as Workflow;
    content.tests = [{ id: "t", answers, expect: expect as "succeeded" }];
    return runTests(content, compileWorkflow(content, catalog).compiled!, next).map((f) => f.code);
  };
  assert.deepEqual(found({}), []);
  assert.deepEqual(found({ ghost: "approved" }), ["test_invalid"]);                 // C-26 names no step
  assert.deepEqual(found({ pay: "approved" }), ["test_invalid"]);                   // C-27 an answer that step cannot give
  assert.deepEqual(found({ pay: "failed" }), ["test_failed"]);                      // C-28
  assert.deepEqual(runTests(refund() as unknown as Workflow, compileWorkflow(refund(), catalog).compiled!, next).map((f) => f.code),
    ["test_required"]);                                                             // C-29 acts, untested
  const warned = compileWorkflow(flow([node("a", "action", { operation: "refund.request" }), node("e", "end")], [edge("a", "e")]), catalog);
  assert.deepEqual(warned.findings.map((f) => [f.code, f.severity]), [["action_without_approval", "warning"]]); // C-30
});

test("every platform template is valid for its kind, and its policy tests pass in Phase 15", () => {
  const all: Catalog = { ...catalog, decisionTypes: ["refund.eligibility", "return.eligibility"] };
  for (const t of TEMPLATES) {
    if (t.kind === "workflow") {
      const built = compileWorkflow(t.content, all);
      assert.deepEqual(built.findings.filter((f) => f.severity === "error"), [], t.id);
      assert.deepEqual(runTests(t.content as Workflow, built.compiled!, next), [], t.id);
    } else if (t.kind === "sla_targets") {
      assert.deepEqual(compileSla(t.content).findings, [], t.id);
    } else {
      assert.ok(compilePolicy("x-returns", t.content).compiled, t.id);
    }
  }
});

test("generated policies are accepted by Phase 15 and behave at their boundaries", () => {
  for (const content of [{ template: "return_window", parameters: { windowDays: 14 } },
    { template: "refund_review_threshold", parameters: { currency: "NGN", autoApproveMaxMinor: 2500 } }]) {
    const doc = compilePolicy("shop-rules", content).compiled!.document;
    assert.deepEqual(documentProblems(doc, "tenant"), []);
    const run = runPolicyTests({ owner: "tenant", key: doc.key, version: 1, sha256: "x", document: doc as never });
    assert.equal(run.passed, true, JSON.stringify(run));
  }
});

test("C-31..C-36 a tenant cannot set a policy beyond the platform's bounds or leave the tenant layer", () => {
  const bad = (content: unknown) => compilePolicy("p", content).compiled === null;
  assert.ok(bad({ template: "refund_review_threshold", parameters: { currency: "USD", autoApproveMaxMinor: PLATFORM_AUTO_APPROVE_CEILING_MINOR + 1 } })); // C-31
  assert.ok(bad({ template: "refund_review_threshold", parameters: { currency: "USD", autoApproveMaxMinor: -1 } }));   // C-32
  assert.ok(bad({ template: "return_window", parameters: { windowDays: 30, layer: "platform_mandatory" } }));          // C-33
  assert.ok(bad({ template: "__proto__", parameters: {} }));                                                            // C-34
  assert.ok(bad({ template: "return_window", parameters: { windowDays: 30 }, rules: [] }));                             // C-35
  assert.ok(bad({ template: "return_window", parameters: { windowDays: 1e9 } }));                                       // C-36
});

test("C-37..C-40 service levels are bounded and coherent", () => {
  const t = (over: Record<string, unknown>) => ({ priority: 1, firstResponseMinutes: 10, resolutionMinutes: 20, warningPercent: 80,
    pauseOnCustomer: true, pauseOnExternal: false, ...over });
  const code = (targets: unknown[]) => compileSla({ targets }).findings.map((f) => f.code);
  assert.deepEqual(code([t({})]), []);
  assert.deepEqual(code([t({ firstResponseMinutes: 30 })]), ["response_after_resolution"]);   // C-37
  assert.deepEqual(code([t({}), t({})]), ["priority_twice"]);                                 // C-38
  assert.deepEqual(code([t({ priority: 5 })]), ["invalid_field"]);                            // C-39
  assert.deepEqual(code([t({ tenant_id: "other" })]), ["unknown_field"]);                     // C-40
});

test("a difference is described by what it changes, and moving a node is not a change", () => {
  const a = refund(), b = refund();
  (b.nodes[1] as { x: number }).x = 500;
  assert.deepEqual(semanticDiff(a, b), []);
  b.nodes.splice(1, 1);
  b.edges = [edge("gate", "pay"), edge("gate", "tell", "matched"), edge("pay", "done"), edge("tell", "done")];
  const changes = semanticDiff(a, b);
  assert.ok(changes.some((c) => c.what === "step ok" && c.kind === "removed" && c.sensitive));
  assert.ok(changes.some((c) => c.what === "connection gate next" && c.sensitive));
});
