import { test } from "node:test";
import assert from "node:assert/strict";
import { createHeartbeats, redact, severityOf, traceFrom, withTrace, currentTrace } from "../shared/telemetry.ts";
import { createRecoveryGate } from "../../modules/reliability/api/index.ts";
import { summarise } from "../../tools/reliability/load.ts";
import { load } from "../../tools/reliability/chaos.ts";
import { certificateExpiry } from "../shared/certificates.ts";

test("a recorded correlation id carries the trace; anything else starts a new one", () => {
  assert.equal(traceFrom("0b5f9c1e-2a44-4c8e-9d51-7f1a2b3c4d5e").traceId, "0b5f9c1e2a444c8e9d517f1a2b3c4d5e");
  assert.notEqual(traceFrom("'; drop table").traceId, "'; drop table");
  assert.equal(traceFrom("0".repeat(32)).traceId.length, 32);
  assert.notEqual(traceFrom("0".repeat(32)).traceId, "0".repeat(32));
  withTrace(undefined, () => assert.ok(currentTrace()));
  assert.equal(currentTrace(), undefined);
});

test("sensitive field names are masked, counts of tokens are not", () => {
  const out = redact({ password: "x", access_token: "y", input_tokens: 5, email: "a@b", code: "ok", note: "n".repeat(300) });
  assert.deepEqual([out.password, out.access_token, out.input_tokens, out.email, out.code], ["[redacted]", "[redacted]", 5, "[redacted]", "ok"]);
  assert.equal(String(out.note).length, 201);
  assert.equal(severityOf("worker.failed"), "error");
});

test("a loop that stops beating is reported stalled", () => {
  let now = 0;
  const beats = createHeartbeats(() => now);
  beats.register("a", 1000);
  beats.register("b", 1000);
  now = 900;
  beats.beat("a");
  now = 1500;
  assert.deepEqual(beats.stalled(), ["b"]);
});

test("load figures count server errors and failures, not refusals", () => {
  const s = summarise([10, 20, 30, 40], { "401": 2, "503": 1, failed: 1 }, 2);
  assert.deepEqual([s.total, s.perSecond, s.errorRatio, s.p50, s.p95], [4, 2, 0.5, 20, 40]);
});

test("every experiment says what it expects, what stops it and how it is undone", () => {
  const all = load();
  assert.equal(new Set(all.map((x) => x.id)).size, all.length);
  for (const x of all) assert.ok(x.hypothesis && x.abort && x.blastRadius && (x.network || (x.inject && x.restore)), x.id);
});

test("an unreadable certificate counts as expired", () => {
  assert.deepEqual(certificateExpiry("/nowhere/server.crt"), [{ file: "server.crt", seconds: 0 }]);
  assert.deepEqual(certificateExpiry(undefined), []);
});

test("work waits while a recovery hold stands, and when the hold cannot be read", async () => {
  let answer: boolean | Error = false, now = 0;
  const gate = createRecoveryGate({ query: async () => {
    if (answer instanceof Error) throw answer;
    return { rows: [{ held: answer }] };
  } }, { ttlMs: 10, now: () => now });
  assert.equal(await gate(), false);
  answer = true;
  assert.equal(await gate(), false, "cached");
  now = 20;
  assert.equal(await gate(), true);
  answer = new Error("down");
  now = 40;
  assert.equal(await gate(), true);
});
