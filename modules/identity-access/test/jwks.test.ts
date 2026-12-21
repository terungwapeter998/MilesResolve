import { test } from "node:test";
import assert from "node:assert/strict";
import { createJwksSource, startLogin, finishLogin, type JwksFetch, type OidcClient, type FetchFn } from "../api/index.ts";
import { rsa, token, goodClaims, ISSUER, CLIENT, NOW } from "./oidc-fixture.ts";

const R = rsa("r1");
const URL_ = "https://id.example.test/realms/mr/protocol/openid-connect/certs";
function harness(over: { body?: () => string; ok?: boolean; fail?: () => boolean } = {}) {
  let t = 0, calls = 0;
  const fetchFn: JwksFetch = async () => {
    calls++;
    if (over.fail?.()) throw new Error("network");
    return { ok: over.ok ?? true, status: 200, text: async () => (over.body ? over.body() : JSON.stringify({ keys: [R.jwk] })) };
  };
  const src = createJwksSource({ url: URL_, fetchFn, nowMs: () => t * 1000, ttlSeconds: 300, minRefreshSeconds: 30, maxStaleSeconds: 3600 });
  return { src, calls: () => calls, at: (s: number) => { t = s; } };
}

test("keys are fetched once and served from cache until the ttl passes", async () => {
  const h = harness();
  await h.src.keys(); await h.src.keys();
  assert.equal(h.calls(), 1);
  h.at(299); await h.src.keys(); assert.equal(h.calls(), 1);
  h.at(301); await h.src.keys(); assert.equal(h.calls(), 2);
});
test("concurrent callers share one request", async () => {
  const h = harness();
  await Promise.all([h.src.keys(), h.src.keys(), h.src.refresh(), h.src.keys()]);
  assert.equal(h.calls(), 1);
});
test("refresh is rate limited: random key ids cannot make us hammer the issuer", async () => {
  const h = harness();
  await h.src.keys();
  for (let i = 0; i < 50; i++) await h.src.refresh();
  assert.equal(h.calls(), 1);
  h.at(31); await h.src.refresh(); assert.equal(h.calls(), 2);
});
test("an unreachable issuer: bounded stale keys are used, then the call fails closed", async () => {
  let down = false;
  const h = harness({ fail: () => down });
  await h.src.keys();
  down = true;
  h.at(400); assert.equal((await h.src.keys()).length, 1);       // stale but inside the bound
  h.at(3601); await assert.rejects(h.src.keys(), /unavailable/);  // past the bound
  const cold = harness({ fail: () => true });
  await assert.rejects(cold.src.keys(), /unavailable/);           // nothing cached
});
test("bad, empty, oversized or non-key responses are refused", async () => {
  for (const body of ["not json", "{}", JSON.stringify({ keys: [] }), JSON.stringify({ keys: [1, "a", null] }), "x".repeat(70_000)]) {
    await assert.rejects(harness({ body: () => body }).src.keys(), /unavailable/);
  }
  await assert.rejects(harness({ ok: false }).src.keys(), /unavailable/);
  const many = JSON.stringify({ keys: Array.from({ length: 60 }, (_, i) => ({ kty: "RSA", kid: `k${i}` })) });
  assert.equal((await harness({ body: () => many }).src.keys()).length, 20);
});
test("an insecure or malformed key url is refused at creation", () => {
  const fetchFn: JwksFetch = async () => ({ ok: true, status: 200, text: async () => "{}" });
  for (const url of ["http://id.example.test/certs", "ftp://x/y", "nope", ""]) assert.throws(() => createJwksSource({ url, fetchFn }));
  assert.doesNotThrow(() => createJwksSource({ url: "http://localhost:8081/certs", fetchFn }));
});
test("login survives a key rotation: an unknown key id triggers one refresh and one retry", async () => {
  const client: OidcClient = { provider: "keycloak", issuer: ISSUER, clientId: CLIENT, clientSecret: "s", authorizationEndpoint: `${ISSUER}/auth`,
    tokenEndpoint: `${ISSUER}/token`, redirectUri: "https://app.example.test/cb" };
  const { saved } = startLogin(client);
  const id = token(R, "RS256", goodClaims({ nonce: saved.nonce }));
  const fetchFn: FetchFn = async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ id_token: id }) });
  let refreshed = 0;
  const stale = async () => [rsa("old").jwk];
  const ok = await finishLogin({ client, params: { code: "c", state: saved.state }, saved, fetchFn, keys: stale, refreshKeys: async () => { refreshed++; return [R.jwk]; }, now: NOW });
  assert.ok(ok.ok); assert.equal(refreshed, 1);
  const stillBad = await finishLogin({ client, params: { code: "c", state: saved.state }, saved, fetchFn, keys: stale, refreshKeys: async () => { refreshed++; return [rsa("other").jwk]; }, now: NOW });
  assert.ok(!stillBad.ok); assert.equal(refreshed, 2);
  const noRefresh = await finishLogin({ client, params: { code: "c", state: saved.state }, saved, fetchFn, keys: stale, now: NOW });
  assert.ok(!noRefresh.ok);
});
