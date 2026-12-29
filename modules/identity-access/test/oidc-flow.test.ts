import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { startLogin, finishLogin, validateClient, type OidcClient, type FetchFn } from "../api/index.ts";
import { rsa, token, goodClaims, ISSUER, CLIENT, NOW } from "./oidc-fixture.ts";

const R = rsa("r1");
const client: OidcClient = {
  provider: "keycloak", issuer: ISSUER, clientId: CLIENT, clientSecret: "s3cret-value-xyz",
  authorizationEndpoint: `${ISSUER}/protocol/openid-connect/auth`, tokenEndpoint: `${ISSUER}/protocol/openid-connect/token`,
  redirectUri: "https://app.example.test/auth/callback",
};
const keys = async () => [R.jwk];
const reply = (body: string, ok = true): FetchFn => async () => ({ ok, status: ok ? 200 : 400, text: async () => body });

test("the login URL carries PKCE S256, state, nonce and an exact redirect; each start is unique", () => {
  const a = startLogin(client);
  const u = new URL(a.url);
  assert.equal(u.searchParams.get("response_type"), "code");
  assert.equal(u.searchParams.get("code_challenge_method"), "S256");
  assert.equal(u.searchParams.get("code_challenge"), createHash("sha256").update(a.saved.codeVerifier).digest("base64url"));
  assert.equal(u.searchParams.get("state"), a.saved.state);
  assert.equal(u.searchParams.get("nonce"), a.saved.nonce);
  assert.equal(u.searchParams.get("redirect_uri"), client.redirectUri);
  assert.ok(!a.url.includes(a.saved.codeVerifier) && !a.url.includes(client.clientSecret));
  const b = startLogin(client);
  assert.notEqual(a.saved.state, b.saved.state);
  assert.notEqual(a.saved.nonce, b.saved.nonce);
});
test("the provider is told to ask for credentials, so signing out here is not undone by its own session", () => {
  assert.equal(new URL(startLogin(client).url).searchParams.get("prompt"), "login");
});
test("insecure or wildcard configuration is refused", () => {
  assert.equal(validateClient(client), undefined);
  assert.ok(validateClient({ ...client, tokenEndpoint: "http://id.example.test/token" }));
  assert.equal(validateClient({ ...client, tokenEndpoint: "http://localhost:8080/token" }), undefined);
  assert.ok(validateClient({ ...client, redirectUri: "https://app.example.test/*" }));
  assert.ok(validateClient({ ...client, clientSecret: "" }));
  assert.throws(() => startLogin({ ...client, issuer: "not a url" }));
});
test("a good callback exchanges the code with the verifier and yields a verified assertion", async () => {
  const { saved } = startLogin(client);
  let seen: { url: string; body: URLSearchParams; redirect: string } | undefined;
  const id = token(R, "RS256", goodClaims({ nonce: saved.nonce }));
  const fetchFn: FetchFn = async (url, init) => { seen = { url, body: new URLSearchParams(init.body), redirect: init.redirect }; return { ok: true, status: 200, text: async () => JSON.stringify({ id_token: id, access_token: "ignored" }) }; };
  const r = await finishLogin({ client, params: { code: "abc", state: saved.state }, saved, fetchFn, keys, now: NOW });
  assert.ok(r.ok);
  assert.equal(r.assertion.subject, "kc-sub-1");
  assert.equal(seen?.url, client.tokenEndpoint);
  assert.equal(seen?.body.get("code_verifier"), saved.codeVerifier);
  assert.equal(seen?.body.get("grant_type"), "authorization_code");
  assert.equal(seen?.redirect, "error");
});
test("a wrong state, a provider error or a missing code never reaches the token endpoint", async () => {
  const { saved } = startLogin(client);
  let calls = 0;
  const fetchFn: FetchFn = async () => { calls++; return { ok: true, status: 200, text: async () => "{}" }; };
  for (const params of [{ code: "abc", state: "other" }, { code: "abc" }, { state: saved.state }, { code: "", state: saved.state }, { error: "access_denied", code: "abc", state: saved.state }]) {
    assert.equal((await finishLogin({ client, params, saved, fetchFn, keys, now: NOW })).ok, false);
  }
  assert.equal(calls, 0);
});
test("a token minted for another login (wrong nonce) is refused", async () => {
  const { saved } = startLogin(client);
  const id = token(R, "RS256", goodClaims({ nonce: "someone-elses" }));
  const r = await finishLogin({ client, params: { code: "abc", state: saved.state }, saved, fetchFn: reply(JSON.stringify({ id_token: id })), keys, now: NOW });
  assert.ok(!r.ok && /nonce/.test(r.internalReason));
});
test("bad responses, oversize bodies and network failures all fail closed and never echo the secret", async () => {
  const { saved } = startLogin(client);
  const params = { code: "abc", state: saved.state };
  const throws: FetchFn = async () => { throw new Error(`connect failed using ${client.clientSecret}`); };
  for (const fetchFn of [reply("{}"), reply("not json"), reply("x".repeat(70_000)), reply("{}", false), throws, reply(JSON.stringify({ id_token: 5 }))]) {
    const r = await finishLogin({ client, params, saved, fetchFn, keys, now: NOW });
    assert.ok(!r.ok);
    assert.ok(!r.internalReason.includes(client.clientSecret));
  }
  const dead = await finishLogin({ client, params, saved, fetchFn: reply("{}"), keys: async () => { throw new Error("jwks down"); }, now: NOW });
  assert.equal(dead.ok, false);
});

test("a stronger authentication level can be requested, and is absent unless asked for", () => {
  assert.equal(new URL(startLogin(client).url).searchParams.get("acr_values"), null);
  assert.equal(new URL(startLogin(client, { acrValues: "2" }).url).searchParams.get("acr_values"), "2");
});
