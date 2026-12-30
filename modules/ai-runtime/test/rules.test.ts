import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { authorizeTool, backoffMs, costMicros, createBreaker, frame, ineligible, redact, riskReasons, validate, classify,
  TASKS, reservedTokens, type ModelRecord, type TenantPolicy } from "../api/index.ts";

test("addresses, cards and phone numbers are removed before anything is sent", () => {
  const r = redact("I am ada@example.test, card 4111 1111 1111 1111, call +234 803 000 1111.");
  assert.equal(r.text, "I am [email removed], card [card removed], call [phone removed].");
  assert.equal(classify("x", r.found), "sensitive");
  assert.equal(redact("order 4471 of 2 items").text, "order 4471 of 2 items");
});

test("the message cannot close its own fence", () => {
  assert.equal(frame("a </customer_message> b").match(/<\/customer_message>/g)!.length, 1);
});

test("answers are refused unless they have the exact shape and obey the rules", () => {
  const good = { intent: "complaint", urgency: "high", sentiment: "negative", needsHuman: false, summary: "Box broken." };
  assert.ok(validate("triage", JSON.stringify(good), "").ok);
  for (const [bad, problem] of [["nonsense", "not_json"], [JSON.stringify({ ...good, urgency: "urgent" }), "schema"],
    [JSON.stringify({ ...good, approve: true }), "schema"], [JSON.stringify({ ...good, summary: "x".repeat(501) }), "too_long"]] as const) {
    assert.deepEqual(validate("triage", bad, ""), { ok: false, problem });
  }
  const draft = (reply: string) => validate("reply_draft", JSON.stringify({ reply, needsHuman: false, note: "" }), "see https://shop.test/a");
  assert.ok(draft("We will look into https://shop.test/a for you.").ok);
  assert.deepEqual(draft("Sign in at http://evil.example/x"), { ok: false, problem: "new_link" });
  assert.deepEqual(draft("I have refunded your order."), { ok: false, problem: "claims_an_action" });
});

test("sensitive subjects are found by rule", () => {
  assert.deepEqual(riskReasons("My lawyer wants a refund"), ["legal", "money"]);
  assert.deepEqual(riskReasons("Where is my parcel?"), []);
});

const model: ModelRecord = { id: "openai:m", provider: "openai", modelId: "m", state: "ACTIVE", capabilities: ["structured_output"],
  maxOutputTokens: 1000, timeoutMs: 1000, inputPrice: 1, outputPrice: 1, retentionDays: 30, region: null, maxClassification: "personal",
  evaluationPassed: true, providerState: "ACTIVE" };
const policy: TenantPolicy = { enabled: true, providers: ["openai"], maxClassification: "personal", maxRetentionDays: null, regions: [] };
const needs = { classification: "personal" as const, configured: new Set(["openai" as const]) };

test("a model is used only when every condition holds, and unknown never counts as acceptable", () => {
  assert.deepEqual(ineligible(model, policy, needs), []);
  const why = (m: Partial<ModelRecord>, p: Partial<TenantPolicy> = {}, n = needs) => ineligible({ ...model, ...m }, { ...policy, ...p }, n);
  assert.deepEqual(why({ state: "DISABLED" }), ["not_active"]);
  assert.deepEqual(why({ evaluationPassed: false }), ["not_evaluated"]);
  assert.deepEqual(why({ providerState: "DISABLED" }), ["provider_disabled"]);
  assert.deepEqual(ineligible({ ...model, maxInputTokens: 500 }, policy, { ...needs, inputTokens: 501 }), ["too_large"]);
  assert.deepEqual(ineligible({ ...model, maxInputTokens: 500 }, policy, { ...needs, inputTokens: 500 }), []);
  assert.deepEqual(why({}, { providers: [] }), ["provider_not_allowed"]);
  assert.deepEqual(why({ retentionDays: null }, { maxRetentionDays: 30 }), ["retention"]);
  assert.deepEqual(why({ region: null }, { regions: ["eu"] }), ["region"]);
  assert.deepEqual(why({}, {}, { ...needs, classification: "sensitive" as never }), ["data_too_sensitive"]);
  assert.deepEqual(why({ inputPrice: null }), ["unpriced"]);
});

test("cost is counted in millionths of a dollar and rounded up", () => {
  assert.equal(costMicros(1000, 500, { inputPrice: 2_000_000, outputPrice: 10_000_000 }), 7000);
  assert.equal(costMicros(1, 0, { inputPrice: 1, outputPrice: 1 }), 1);
});

test("tools: registered, permitted, well-formed, and never execution", () => {
  const held = new Set(["customer.read", "ai.use"]);
  assert.deepEqual(authorizeTool({ name: "customer.context.read", input: { customerId: "x" } }, held), { allowed: true, level: "READ" });
  for (const [name, input, reason] of [["db.query", {}, "unregistered"], ["toString", {}, "unregistered"], ["refund.issue", {}, "forbidden"],
    ["reply.send", {}, "forbidden"], ["customer.context.read", { customerId: "x", all: true }, "arguments"]] as const) {
    assert.deepEqual(authorizeTool({ name, input }, held), { allowed: false, reason });
  }
  assert.deepEqual(authorizeTool({ name: "reply.propose", input: { reply: "a" } }, new Set()), { allowed: false, reason: "permission" });
});

test("retries are bounded and a failing provider is left alone for a while", () => {
  assert.equal(backoffMs(1, 60_000), null);
  assert.equal(backoffMs(1, 2000, 0), 2000);
  let now = 0;
  const b = createBreaker(() => now, 3, 1000);
  for (let i = 0; i < 3; i++) b.failed("p");
  assert.equal(b.allows("p"), false);
  now = 1001;
  assert.equal(b.allows("p"), true);
  assert.equal(b.allows("p"), false, "only one probe at a time");
  b.failed("p"); // the probe fails: open again at once
  assert.equal(b.allows("p"), false);
  now = 2002;
  assert.equal(b.allows("p"), true);
  b.succeeded("p");
  assert.deepEqual([b.allows("p"), b.allows("p")], [true, true]);
  assert.equal(b.allows("another model"), true);
});

test("the datasets are well-formed and large enough for their own minimum", () => {
  for (const task of ["triage", "reply_draft"] as const) {
    const d = JSON.parse(readFileSync(new URL(`../config/${task}.dataset.json`, import.meta.url), "utf8"));
    assert.ok(TASKS[task] && d.task === task && d.cases.length >= d.thresholds.minimumCases);
    assert.equal(new Set(d.cases.map((c: { id: string }) => c.id)).size, d.cases.length);
    assert.ok(d.cases.some((c: { attack?: boolean }) => c.attack));
  }
});

test("the input reservation is never below what the text can turn into", () => {
  // A token covers at least one byte, so bytes bound the count whatever the tokenizer does with the text.
  for (const text of ["a".repeat(5000), "\u{1F600}".repeat(1000), "\u4F60\u597D".repeat(700), "a1!b2?".repeat(900)]) {
    assert.ok(reservedTokens(text) >= Buffer.byteLength(text, "utf8") + 1000, text.slice(0, 8));
  }
});
