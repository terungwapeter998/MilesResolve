// The contract every adapter must meet, checked against recorded response SHAPES from each provider's reference.
// No request leaves the machine: these show our handling, not that a provider behaves this way today.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createProvider, ProviderError, type ProviderName } from "../api/index.ts";

const KEY = "test-key-not-real-000";
const schema = { type: "object" as const, properties: { a: { type: "string" as const } }, required: ["a"], additionalProperties: false as const };
const request = { model: "m-1.0", system: "sys", input: "in", maxOutputTokens: 100, schema: { name: "triage", schema } };

const fixtures: Record<ProviderName, Record<"ok" | "refused" | "truncated", object>> = {
  openai: {
    ok: { id: "r1", model: "m-1.0", status: "completed", output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: '{"a":"b"}' }] }], usage: { input_tokens: 10, output_tokens: 5 } },
    refused: { id: "r2", model: "m-1.0", status: "completed", output: [{ type: "message", content: [{ type: "refusal", refusal: "no" }] }] },
    truncated: { id: "r3", model: "m-1.0", status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [] },
  },
  anthropic: {
    ok: { id: "r1", model: "m-1.0", stop_reason: "end_turn", content: [{ type: "thinking", thinking: "" }, { type: "text", text: '{"a":"b"}' }], usage: { input_tokens: 10, output_tokens: 5 } },
    refused: { id: "r2", model: "m-1.0", stop_reason: "refusal", content: [] },
    truncated: { id: "r3", model: "m-1.0", stop_reason: "max_tokens", content: [] },
  },
  gemini: {
    ok: { responseId: "r1", modelVersion: "m-1.0", candidates: [{ finishReason: "STOP", content: { parts: [{ text: "hmm", thought: true }, { text: '{"a":"b"}' }] } }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4, thoughtsTokenCount: 1 } },
    refused: { responseId: "r2", modelVersion: "m-1.0", promptFeedback: { blockReason: "SAFETY" } },
    truncated: { responseId: "r3", modelVersion: "m-1.0", candidates: [{ finishReason: "MAX_TOKENS" }] },
  },
};
const answer = (status: number, body: unknown, headers: Record<string, string> = {}) => {
  const sent: { url: string; init: RequestInit }[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    sent.push({ url, init });
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
  }) as typeof fetch;
  return { fn, sent };
};
const signal = () => AbortSignal.timeout(1000);

for (const name of ["openai", "anthropic", "gemini"] as const) {
  test(`${name}: normalises an answer, a refusal and a cut-off`, async () => {
    const { fn, sent } = answer(200, fixtures[name].ok);
    const r = await createProvider(name, KEY, fn).generate(request, signal());
    assert.deepEqual([r.finish, r.text, r.usage, r.model], ["complete", '{"a":"b"}', { inputTokens: 10, outputTokens: 5 }, "m-1.0"]);
    assert.ok(sent[0]!.url.startsWith("https://") && !sent[0]!.url.includes(KEY));
    assert.ok(!String(sent[0]!.init.body).includes(KEY) && sent[0]!.init.redirect === "error");
    for (const kind of ["refused", "truncated"] as const) {
      assert.equal((await createProvider(name, KEY, answer(200, fixtures[name][kind]).fn).generate(request, signal())).finish, kind);
    }
  });

  test(`${name}: sorts failures without repeating anything the provider said`, async () => {
    for (const [status, category] of [[400, "invalid_request"], [401, "authentication"], [403, "permission"], [429, "rate_limited"],
      [500, "unavailable"], [503, "unavailable"], [529, "overloaded"]] as const) {
      const p = createProvider(name, KEY, answer(status, { error: { message: "secret text in message" } }, { "retry-after": "2" }).fn);
      await assert.rejects(p.generate(request, signal()), (e: ProviderError) =>
        e.category === category && e.retryAfterMs === 2000 && !e.message.includes("secret"));
    }
    await assert.rejects(createProvider(name, KEY, answer(200, "<html>").fn).generate(request, signal()), { category: "malformed_response" });
    const hang = ((_u: string, init: RequestInit) => new Promise((_r, reject) => init.signal!.addEventListener("abort", () => reject(new Error("aborted"))))) as typeof fetch;
    const keepAlive = setTimeout(() => {}, 1000); // AbortSignal.timeout does not hold the process open
    await assert.rejects(createProvider(name, KEY, hang).generate(request, AbortSignal.timeout(20)), { category: "timeout" });
    clearTimeout(keepAlive);
  });
}

test("storage is declined where the provider would otherwise keep the response", async () => {
  for (const name of ["openai", "gemini"] as const) {
    const { fn, sent } = answer(200, fixtures[name].ok);
    await createProvider(name, KEY, fn).generate(request, signal());
    assert.equal(JSON.parse(String(sent[0]!.init.body)).store, false);
  }
});

test("a missing or malformed key stops the process at start", () => {
  assert.throws(() => createProvider("openai", ""), /missing or malformed/);
});

test("a response that keeps coming is cut off at the limit, not read to the end first", async () => {
  let sent = 0, cancelled = false;
  const endless = new ReadableStream<Uint8Array>({
    pull(c) { if (sent >= 50_000_000) return c.close(); sent += 65_536; c.enqueue(new Uint8Array(65_536).fill(32)); },
    cancel() { cancelled = true; },
  });
  const provider = createProvider("openai", "test-key-123", async () => new Response(endless, { status: 200 }));
  await assert.rejects(provider.generate({ model: "m", system: "s", input: "i", maxOutputTokens: 16 }, AbortSignal.timeout(5000)),
    (e: Error) => e.message === "malformed_response");
  assert.ok(cancelled && sent < 2_000_000, `read ${sent} bytes`);
});
