import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileSecrets } from "../shared/secrets.ts";
import { createMetrics } from "../shared/metrics.ts";
import { createLimiter } from "../../modules/interaction/api/index.ts";

const dir = mkdtempSync(join(tmpdir(), "mr-secrets-"));
mkdirSync(join(dir, "hooks"));
writeFileSync(join(dir, "hooks", "a"), "current-secret\n");
writeFileSync(join(dir, "hooks", "a.previous"), "old-secret");
writeFileSync(join(dir, "hooks", "b"), "only-secret");

test("secrets are read from mounted files, current first, without the trailing newline", async () => {
  assert.deepEqual(await fileSecrets(join(dir))("hooks/a"), ["current-secret", "old-secret"]);
  assert.deepEqual(await fileSecrets(join(dir))("hooks/b"), ["only-secret"]);
});
test("a missing secret verifies nothing, and a reference cannot leave the directory", async () => {
  const read = fileSecrets(join(dir, "hooks"));
  assert.deepEqual(await read("missing"), []);
  for (const bad of ["../hooks/a", "/etc/passwd", "a/../../x", "..", "C:/x"]) assert.deepEqual(await read(bad), [], bad);
});
test("the limiter allows a fixed number per key per minute and stays bounded", () => {
  let now = 0;
  const allow = createLimiter({ perMinute: 2, maxKeys: 3, now: () => now });
  assert.deepEqual([allow("a"), allow("a"), allow("a"), allow("b")], [true, true, false, true]);
  now = 60_000;
  assert.equal(allow("a"), true);
  for (const k of ["b", "c"]) assert.equal(allow(k), true);
  assert.equal(allow("d"), false, "a flood of new keys is refused, not remembered without limit");
});
test("metrics count by bounded labels only", () => {
  const m = createMetrics();
  m.log("ingest.rejected", { reason: "signature", connectionId: "c-1" });
  m.log("ingest.rejected", { reason: "signature", connectionId: "c-2" });
  m.log("event.parked", { consumer: "x.y", code: "db_23505", tenantId: "t", eventId: "e" });
  m.gauge("mr_backlog", { consumer: "x.y", state: "pending" }, 4);
  const text = m.render();
  assert.match(text, /mr_events_total\{name="ingest.rejected",reason="signature"\} 2/);
  assert.match(text, /mr_events_total\{name="event.parked",consumer="x.y",code="db_23505"\} 1/);
  assert.match(text, /mr_backlog\{consumer="x.y",state="pending"\} 4/);
  assert.doesNotMatch(text, /c-1|tenantId|eventId/);
});
test("cost, tokens and time add up, with what was estimated kept apart from what was reported", () => {
  const m = createMetrics();
  const call = { provider: "openai", code: "ok", input_tokens: 100, output_tokens: 20, cost_micros: 140, latency_ms: 30 };
  m.log("ai.request", { ...call, estimated: "no" });
  m.log("ai.request", { ...call, estimated: "no" });
  m.log("ai.request", { ...call, estimated: "yes", code: "timeout" });
  const text = m.render();
  assert.match(text, /mr_cost_micros_total\{name="ai.request",code="ok",provider="openai",estimated="no"\} 280/);
  assert.match(text, /mr_cost_micros_total\{name="ai.request",code="timeout",provider="openai",estimated="yes"\} 140/);
  assert.match(text, /mr_input_tokens_total\{name="ai.request",code="ok",provider="openai",estimated="no"\} 200/);
  assert.match(text, /mr_latency_ms_total\{name="ai.request",code="ok",provider="openai",estimated="no"\} 60/);
});
