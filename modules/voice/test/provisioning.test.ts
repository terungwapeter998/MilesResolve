import assert from "node:assert/strict";
import { test } from "node:test";
import { ProviderFailure, afterFailure, categoryOf } from "../api/index.ts";

test("a refusal ends an attempt; a lost answer or a busy provider is tried again later", () => {
  assert.equal(afterFailure("rejected", 1).state, "failed");
  assert.equal(afterFailure("authentication", 1).state, "failed");
  for (const category of ["timeout", "connection_lost", "server_error", "malformed_response", "not_sent", "rate_limited",
    "overloaded"] as const) {
    assert.equal(afterFailure(category, 1).state, "requested", category);
  }
});

test("the wait grows and is bounded", () => {
  const wait = (attempt: number) => (afterFailure("timeout", attempt) as { delaySeconds: number }).delaySeconds;
  assert.ok(wait(2) > wait(1));
  assert.equal(wait(50), 3600);
});

test("an unnamed error is a lost connection, or a timeout once the deadline has passed", () => {
  assert.equal(categoryOf(new Error("x"), new AbortController().signal), "connection_lost");
  assert.equal(categoryOf(new Error("x"), AbortSignal.abort()), "timeout");
  assert.equal(categoryOf(new ProviderFailure("rejected"), AbortSignal.abort()), "rejected");
});
