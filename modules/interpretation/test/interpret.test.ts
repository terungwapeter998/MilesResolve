import { test } from "node:test";
import assert from "node:assert/strict";
import { interpret, score } from "../domain/interpret.ts";

const text = "I want a refund for order A-1009. Can it arrive Friday?";
const input = { sent: text, original: text, spans: [], riskReasons: [] as string[] };
const value = (over: Record<string, unknown> = {}) => ({
  languages: [{ code: "en", quote: "I want a refund" }],
  intents: [{ code: "refund.request", role: "primary", basis: "explicit", quote: "I want a refund" },
    { code: "order.tracking", role: "secondary", basis: "inferred", quote: "Can it arrive Friday?" }],
  topics: [{ code: "refund", quote: "refund" }],
  entities: [{ type: "order_reference", quote: "A-1009" }],
  urgencySignals: [], sentiment: "neutral", abstention: "none", needsHuman: false, ...over,
});
const ok = (v: unknown, extra = {}) => {
  const r = interpret(v as never, { ...input, ...extra });
  assert.ok(r.ok, JSON.stringify(r));
  return r;
};

test("keeps codes and offsets, never the words", () => {
  const r = ok(value());
  assert.equal(r.status, "completed");
  assert.equal(r.result.intents.length, 2);
  const e = r.result.entities[0]!;
  assert.equal(text.slice(e.start, e.end), "A-1009");
  assert.equal(e.method, "model");
  assert.ok(!JSON.stringify(r.result).includes("A-1009") && !JSON.stringify(r.result).includes("refund for"));
});

test("addresses, cards and phones are recorded by rule", () => {
  const original = "Ring +44 20 7946 0958";
  const sent = "Ring [phone removed]";
  const r = interpret(value({ languages: [], intents: [], topics: [], entities: [] }) as never,
    { sent, original, spans: [{ kind: "phone", start: 5, end: 21 }], riskReasons: [] });
  assert.ok(r.ok);
  assert.deepEqual(r.result.entities, [{ type: "phone", start: 5, end: 21, repeated: false, method: "rule" }]);
});

test("one quote that is not in the message rejects the whole answer", () => {
  for (const over of [{ entities: [{ type: "order_reference", quote: "A-9999" }] }, { topics: [{ code: "refund", quote: "" }] }]) {
    assert.deepEqual(interpret(value(over) as never, input), { ok: false, problem: "invalid_evidence" });
  }
});

test("too many items, or a language that is not a code, is refused", () => {
  const many = Array.from({ length: 41 }, () => ({ type: "product", quote: "refund" }));
  assert.deepEqual(interpret(value({ entities: many }) as never, input), { ok: false, problem: "too_many" });
  assert.deepEqual(interpret(value({ languages: [{ code: "English", quote: "refund" }] }) as never, input),
    { ok: false, problem: "invalid_language" });
});

test("a person is needed when the model abstains, finds nothing, asks, or a rule says so", () => {
  for (const [over, extra] of [[{ abstention: "ambiguous" }, {}], [{ intents: [] }, {}], [{ needsHuman: true }, {}], [{}, { riskReasons: ["money"] }],
    [{ intents: [{ code: "unknown", role: "primary", basis: "explicit", quote: "I want" }] }, {}]]) {
    assert.equal(ok(value(over), extra).status, "review_required");
  }
});

test("a message with no letters has no language, whatever the model says", () => {
  const r = interpret(value({ languages: [{ code: "en", quote: "123" }], intents: [], topics: [], entities: [] }) as never,
    { sent: "123 !!", original: "123 !!", spans: [], riskReasons: [] });
  assert.ok(r.ok);
  assert.deepEqual(r.result.languages.map((l) => l.code), ["und"]);
});

test("scoring compares the primary intent, the intent set and abstention, and fails invented evidence", () => {
  assert.deepEqual(score(value(), text), { primary: "refund.request", intents: "order.tracking,refund.request", abstention: "none" });
  assert.equal(score(value({ entities: [{ type: "sku", quote: "nope" }] }), text), null);
});

test("a message full of addresses is refused rather than overflowing what can be stored", () => {
  const spans = Array.from({ length: 41 }, (_, i) => ({ kind: "email" as const, start: i, end: i + 1 }));
  const r = interpret(value({ languages: [], intents: [], topics: [], entities: [] }) as never,
    { sent: "x".repeat(41), original: "x".repeat(41), spans, riskReasons: [] });
  assert.deepEqual(r, { ok: false, problem: "too_many" });
});
