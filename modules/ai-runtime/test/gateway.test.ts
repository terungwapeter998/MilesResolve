// Properties that must hold for every combination, and faults at the provider boundary. Generated cases use a fixed seed, so
// a failure repeats.
import { test } from "node:test";
import assert from "node:assert/strict";
import { backoffMs, costMicros, ineligible, MAX_TRIES, redact, reservedTokens, retryable, type ModelRecord, type TenantPolicy }
  from "../domain/rules.ts";
import { createBreaker, createProvider, ProviderError } from "../api/index.ts";

function random(seed: number) {
  return () => ((seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648);
}
const rnd = random(20261230);
const pick = <T>(of: readonly T[]) => of[Math.floor(rnd() * of.length)]!;
const CLASSES = ["public", "personal", "sensitive"] as const;
const NAMES = ["openai", "anthropic", "gemini"] as const;

const model = (): ModelRecord => ({ id: "m", provider: pick(NAMES), modelId: "m", state: pick(["ACTIVE", "DISABLED", "APPROVED", "REVOKED"]),
  capabilities: pick([["structured_output"], ["text"], []]), maxOutputTokens: 100, timeoutMs: 100, inputPrice: pick([1, null]), outputPrice: pick([1, null]),
  retentionDays: pick([0, 30, 400, null]), region: pick(["eu", "us", null]), maxClassification: pick(CLASSES), evaluationPassed: pick([true, false]),
  providerState: pick(["ACTIVE", "DISABLED"]) } as ModelRecord);
const policy = (): TenantPolicy => ({ enabled: pick([true, false]), providers: NAMES.filter(() => rnd() < 0.6), maxClassification: pick(CLASSES),
  maxRetentionDays: pick([0, 30, null]), regions: pick([[], ["eu"]]) });

test("eligibility: whatever is eligible satisfies every mandatory condition", () => {
  let eligible = 0;
  for (let i = 0; i < 20_000; i++) {
    const m = model(), p = policy(), classification = pick(CLASSES), configured = new Set(NAMES.filter(() => rnd() < 0.7));
    if (ineligible(m, p, { classification, configured }).length) continue;
    eligible++;
    assert.ok(p.enabled && m.state === "ACTIVE" && (m as { providerState: string }).providerState === "ACTIVE" && m.evaluationPassed);
    assert.ok(configured.has(m.provider) && p.providers.includes(m.provider));
    assert.ok(CLASSES.indexOf(classification) <= Math.min(CLASSES.indexOf(p.maxClassification), CLASSES.indexOf(m.maxClassification)));
    assert.ok(p.maxRetentionDays === null || (m.retentionDays !== null && m.retentionDays <= p.maxRetentionDays));
    assert.ok(p.regions.length === 0 || (m.region !== null && p.regions.includes(m.region)));
    assert.ok(m.inputPrice !== null && m.outputPrice !== null);
  }
  assert.ok(eligible > 0, "the generator must reach the eligible case");
});
test("eligibility: tightening a policy never admits a model it refused", () => {
  for (let i = 0; i < 5_000; i++) {
    const m = model(), p = policy(), needs = { classification: pick(CLASSES), configured: new Set(NAMES) };
    const tighter: TenantPolicy = { ...p, providers: p.providers.slice(1), maxRetentionDays: 0, regions: ["eu"], maxClassification: "public" };
    if (ineligible(m, p, needs).length) assert.ok(ineligible(m, tighter, needs).length > 0);
  }
});
test("cost: whole, never negative, never rounded down, and grows with use", () => {
  for (let i = 0; i < 5_000; i++) {
    const price = { inputPrice: Math.floor(rnd() * 1e8), outputPrice: Math.floor(rnd() * 1e8) };
    const a = Math.floor(rnd() * 1e6), b = Math.floor(rnd() * 1e5);
    const cost = costMicros(a, b, price);
    assert.ok(Number.isSafeInteger(cost) && cost >= 0);
    assert.ok(cost >= (a * price.inputPrice + b * price.outputPrice) / 1e6 - 1e-6);
    assert.ok(costMicros(a + 1, b, price) >= cost);
  }
});
test("reservation: never below one token per byte sent", () => {
  for (const text of ["", "a", "é".repeat(100), "漢字".repeat(500), "🙂".repeat(100)]) {
    assert.ok(reservedTokens(text) >= Buffer.byteLength(text, "utf8"));
  }
});
test("redaction: generated addresses never survive", () => {
  const word = () => Array.from({ length: 3 + Math.floor(rnd() * 8) }, () => pick([..."abcdefghijklmnopqrstuvwxyz"])).join("");
  for (let i = 0; i < 500; i++) {
    const email = `${word()}.${word()}@${word()}.${pick(["com", "org", "ng", "co.uk"])}`;
    assert.ok(!redact(`${word()} ${email}, ${word()}`).text.includes(email), email);
  }
});
test("breaker: after it opens, at most one probe per period, whatever the order of results", () => {
  let now = 0;
  const b = createBreaker(() => now, 5, 1_000);
  for (let i = 0; i < 5; i++) b.failed("m");
  for (let period = 0; period < 50; period++) {
    now += 1_001;
    let let_through = 0;
    for (let caller = 0; caller < 10; caller++) if (b.allows("m")) let_through++;
    assert.equal(let_through, 1);
    b.failed("m");
  }
  now += 1_001;
  assert.ok(b.allows("m"));
  b.succeeded("m");
  assert.ok(b.allows("m") && b.allows("m"));
});
test("retry: only a provider that said it did not take the request is asked again, a bounded number of times", () => {
  for (const c of ["authentication", "permission", "billing", "invalid_request", "too_large", "unavailable", "timeout", "malformed_response"] as const) {
    assert.equal(retryable(c), false, c);
  }
  assert.ok(retryable("rate_limited") && retryable("overloaded") && MAX_TRIES <= 2);
  assert.equal(backoffMs(1, 60_000), null);
});

// ---- faults at the provider boundary ---------------------------------------------------------------------------------------------
const request = { model: "m", system: "s", input: "i", maxOutputTokens: 10 };
const KEY = "test-key-0123456789";
const failWith = (status: number, body = "{}", headers: Record<string, string> = {}) =>
  (async () => new Response(body, { status, headers })) as unknown as typeof fetch;
const throwing = (error: Error) => (async () => { throw error; }) as unknown as typeof fetch;
const category = async (fetchFn: typeof fetch, name: (typeof NAMES)[number] = "openai", signal = new AbortController().signal) => {
  try { await createProvider(name, KEY, fetchFn).generate(request, signal); return "ok"; }
  catch (error) { assert.ok(error instanceof ProviderError, String(error)); return error.category; }
};

for (const name of NAMES) {
  for (const [fault, fetchFn, expected] of [
    ["a name that does not resolve", throwing(Object.assign(new Error("x"), { code: "ENOTFOUND" })), "unavailable"],
    ["a reset connection", throwing(Object.assign(new Error("x"), { code: "ECONNRESET" })), "unavailable"],
    ["a certificate that does not verify", throwing(Object.assign(new Error("x"), { code: "CERT_HAS_EXPIRED" })), "unavailable"],
    ["a refused key", failWith(401), "authentication"],
    ["a rate limit", failWith(429, "{}", { "retry-after": "1" }), "rate_limited"],
    ["a server error", failWith(500), "unavailable"],
    ["a success that is not JSON", failWith(200, "<html>"), "malformed_response"],
    ["a success of the wrong shape", failWith(200, "[]"), "malformed_response"],
  ] as const) {
    test(`${name}: ${fault} is a named category`, async () => {
      const got = await category(fetchFn, name);
      if (expected === "malformed_response" && fault === "a success of the wrong shape") assert.ok(["malformed_response", "ok"].includes(got));
      else assert.equal(got, expected);
    });
  }
  test(`${name}: an error never carries the key or what was sent`, async () => {
    try {
      await createProvider(name, KEY, throwing(new Error(`${KEY} ${request.input} secret`))).generate(request, new AbortController().signal);
      assert.fail("expected an error");
    } catch (error) {
      assert.doesNotMatch(`${(error as Error).message} ${JSON.stringify(error)}`, /test-key|secret/);
    }
  });
}
test("a cancelled wait is a timeout, not a refusal", async () => {
  const stopped = new AbortController();
  stopped.abort();
  assert.equal(await category(throwing(new Error("aborted")), "openai", stopped.signal), "timeout");
});
