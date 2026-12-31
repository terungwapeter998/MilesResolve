import test from "node:test";
import assert from "node:assert/strict";
import { judge, nextCheckSeconds, parseCallback, parseStatus } from "../domain/verification.ts";

const ID = "0f8fad5b-d9cb-469f-a165-70867728950e";
const bytes = (v: unknown) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v));

test("only a readable answer about this action establishes anything", () => {
  assert.equal(parseStatus(ID, 200, bytes({ id: ID, status: "completed", reference: "rf/1" })).result, "completed");
  assert.equal(parseStatus(ID, 200, bytes({ id: ID, status: "not_found" })).result, "not_found");
  for (const [status, body] of [[404, { id: ID, status: "failed" }], [200, { id: "another", status: "completed" }],
    [200, "<html>"], [200, { id: ID, status: "done" }], [200, [1]]] as const) {
    assert.equal(parseStatus(ID, status, bytes(body)).result, "unreadable");
  }
});

test("a reference that is not a plain token is dropped", () => {
  assert.equal(parseStatus(ID, 200, bytes({ id: ID, status: "completed", reference: "a b\n" })).reference, null);
});

test("a callback must name an action and a known status", () => {
  assert.equal(parseCallback(bytes({ id: ID, status: "failed" }))?.result, "failed");
  assert.equal(parseCallback(bytes({ id: "x", status: "failed" })), null);
  assert.equal(parseCallback(bytes({ id: ID, status: "not_found" })), null);
});

test("silence is not failure, and a settled outcome is disputed rather than changed", () => {
  for (const result of ["pending", "not_found", "unreadable"] as const) assert.equal(judge("accepted", result).to, null);
  assert.equal(judge("unknown", "completed").to, "succeeded");
  assert.equal(judge("accepted", "failed").to, "failed");
  assert.deepEqual(judge("succeeded", "failed"), { to: null, contradiction: true });
  assert.deepEqual(judge("failed", "failed"), { to: null, contradiction: false });
});

test("checks spread out and stop growing at an hour", () => {
  assert.equal(nextCheckSeconds(1, () => 0), 30);
  assert.equal(nextCheckSeconds(3, () => 0), 120);
  assert.equal(nextCheckSeconds(50, () => 0), 3600);
});
