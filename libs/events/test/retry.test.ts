import { test } from "node:test";
import assert from "node:assert/strict";
import { PermanentError, classify, retryDelaySeconds } from "../src/retry.ts";

test("delay doubles, is capped and is fully jittered", () => {
  const top = (attempt: number) => retryDelaySeconds(attempt, { baseSeconds: 2, maxSeconds: 60 }, () => 0.999999);
  assert.deepEqual([1, 2, 3, 10, 1000].map(top), [2, 4, 8, 60, 60]);
  assert.equal(retryDelaySeconds(5, { baseSeconds: 2, maxSeconds: 60 }, () => 0), 1, "never immediate");
});
test("permanent errors are not retried; anything unrecognised is", () => {
  assert.deepEqual(classify(new PermanentError("unsupported_version")), { permanent: true, code: "unsupported_version" });
  assert.deepEqual(classify(Object.assign(new Error("x"), { code: "23505" })), { permanent: true, code: "db_23505" });
  assert.deepEqual(classify(Object.assign(new Error("x"), { code: "40P01" })), { permanent: false, code: "db_40P01" });
  assert.deepEqual(classify(Object.assign(new Error("x"), { code: "42501" })), { permanent: true, code: "db_42501" });
});
test("error codes never carry the message, which may hold customer data", () => {
  assert.deepEqual(classify(new Error("jane@example.com not found")), { permanent: false, code: "handler_error" });
  assert.equal(new PermanentError("jane@example.com not found").reason, "permanent_error", "free text is not a code");
});
