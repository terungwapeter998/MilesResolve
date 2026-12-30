import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createMetrics } from "../shared/metrics.ts";
import { rotatingProvider } from "../worker/ai.ts";

test("a replaced key is used by the next request, and a removed one fails as authentication", async () => {
  const dir = mkdtempSync(join(tmpdir(), "mr-key-")), file = join(dir, "openai");
  try {
    writeFileSync(file, "first-key-000000");
    const seen: string[] = [];
    const fetchFn = (async (_url: unknown, init: { headers: Record<string, string> }) => {
      seen.push(init.headers.authorization!);
      return new Response("{}", { status: 401 });
    }) as unknown as typeof fetch;
    const provider = rotatingProvider("openai", file, fetchFn);
    const ask = () => provider.generate({ model: "m", system: "s", input: "i", maxOutputTokens: 1 }, new AbortController().signal);
    await assert.rejects(ask(), /authentication/);
    writeFileSync(file, "second-key-11111");
    await assert.rejects(ask(), /authentication/);
    assert.deepEqual(seen, ["Bearer first-key-000000", "Bearer second-key-11111"]);
    rmSync(file);
    await assert.rejects(ask(), /authentication/);
    assert.equal(seen.length, 2, "nothing is sent without a key");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
test("latency is counted into buckets and ids never become labels", () => {
  const m = createMetrics();
  m.log("ai.request", { provider: "openai", latency_ms: 300, tenantId: "abc" });
  const out = m.render();
  assert.match(out, /mr_latency_ms_bucket\{name="ai\.request",provider="openai",le="500"\} 1/);
  assert.doesNotMatch(out, /le="250"/);
  assert.doesNotMatch(out, /abc/);
});
