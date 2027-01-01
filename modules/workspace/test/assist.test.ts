import { test } from "node:test";
import assert from "node:assert/strict";
import { fromRecords, type CaseFacts } from "../domain/assist.ts";
import { DEFINITIONS } from "../domain/metrics.ts";

const facts: CaseFacts = { state: "open", priority: 3, riskFlags: [], categoryId: "c", customerId: "u", assignedTo: "a",
  firstRespondedAt: new Date(), slaState: "other", language: null, reopenCount: 0, openEscalations: 0, unmet: [],
  pendingActions: 0, unknownActions: 0 };
const kinds = (change: Partial<CaseFacts>) => fromRecords({ ...facts, ...change }).map((s) => s.kind);

test("a finished case gets no suggestions", () => {
  assert.deepEqual(fromRecords({ ...facts, state: "closed", customerId: null }), []);
});

test("an unidentified customer, an unknown action and a risk with nothing open are each pointed out", () => {
  assert.ok(kinds({ customerId: null }).includes("missing"));
  assert.ok(kinds({ unknownActions: 1 }).includes("caution"));
  assert.ok(kinds({ riskFlags: ["fraud"] }).includes("escalate"));
  assert.ok(!kinds({ riskFlags: ["fraud"], openEscalations: 1 }).includes("escalate"));
});

test("every suggestion says why, and every figure says what it means", () => {
  for (const s of fromRecords({ ...facts, customerId: null, categoryId: null, assignedTo: null })) assert.ok(s.because);
  assert.equal(new Set(DEFINITIONS.map((d) => d.code)).size, DEFINITIONS.length);
  for (const d of DEFINITIONS) assert.ok(d.definition && d.owner);
});
