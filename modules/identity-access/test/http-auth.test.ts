import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import { createHash } from "node:crypto";
import type { AddressInfo } from "node:net";
import { createAuthHandler, createLimiter, createPendingStore, type AuthHttpConfig, type OidcClient, type FetchFn, type SignInPorts } from "../api/index.ts";
import { rsa, token, goodClaims, ISSUER, CLIENT, NOW } from "./oidc-fixture.ts";

const R = rsa("r1");
const ORIGIN = "https://app.example.test";
const PRINCIPAL = "11111111-1111-4111-8111-111111111111";
const TENANT = "22222222-2222-4222-8222-222222222222";
const SESSION = "33333333-3333-4333-8333-333333333333";
const client: OidcClient = {
  provider: "keycloak", issuer: ISSUER, clientId: CLIENT, clientSecret: "s3cret-value-xyz", mfaAcrValues: ["2"],
  authorizationEndpoint: `${ISSUER}/protocol/openid-connect/auth`, tokenEndpoint: `${ISSUER}/protocol/openid-connect/token`,
  redirectUri: `${ORIGIN}/auth/callback`,
};
const digest = (s: string) => createHash("sha256").update(s).digest("hex");

interface Rig { base: string; calls: { exchange: number; mint: { mfa: boolean }[] }; live: Map<string, "password" | "mfa">; stop(): Promise<void> }
async function rig(over: Partial<AuthHttpConfig> = {}, claims: Record<string, unknown> = {}): Promise<Rig> {
  const calls = { exchange: 0, mint: [] as { mfa: boolean }[] };
  const live = new Map<string, "password" | "mfa">(); // digest of the current refresh secret -> assurance
  let nonce = "";
  const fetchFn: FetchFn = async () => {
    calls.exchange += 1;
    return { ok: true, status: 200, text: async () => JSON.stringify({ id_token: token(R, "RS256", goodClaims({ nonce, ...claims })) }) };
  };
  const signIn: SignInPorts = {
    findLink: async () => ({ principalId: PRINCIPAL, linkState: "active", principalState: "active" }),
    openSession: async (i) => { live.set(i.refreshHash, i.assurance); return SESSION; },
    rotate: async (_s, presented, next) => { const a = live.get(presented); if (!a) return "unknown"; live.delete(presented); live.set(next, a); return "ok"; },
    revoke: async (_s, presented) => live.delete(presented),
  };
  const cfg: AuthHttpConfig = {
    client, allowedOrigin: ORIGIN, postLoginUrl: `${ORIGIN}/home`, secureCookies: true, loginAcr: "2", signIn,
    sessions: { lookup: async (_id, hash) => { const a = live.get(hash); return a ? { principalId: PRINCIPAL, assurance: a } : undefined; } },
    tenants: {
      tenantState: async (t) => (t === TENANT ? "active" : undefined), membershipStatus: async () => "active",
      mintToken: (t, p, mfa) => { calls.mint.push({ mfa }); return `tok:${t}:${p}:${mfa}`; },
    },
    fetchFn, keys: async () => [R.jwk], now: () => NOW, ...over,
  };
  const handler = createAuthHandler(cfg);
  const server: Server = createServer((req, res) => { void handler(req, res); });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return Object.assign({ base, calls, live, stop: () => new Promise<void>((r) => { server.close(() => r()); server.closeAllConnections(); }) }, { setNonce: (n: string) => { nonce = n; } });
}
const cookieOf = (res: Response, name: string) => (res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`)) ?? "");
const valueOf = (setCookie: string) => setCookie.split(";")[0]!.split("=").slice(1).join("=");

async function signInVia(r: Rig & { setNonce(n: string): void }) {
  const login = await fetch(`${r.base}/auth/login`, { redirect: "manual" });
  const target = new URL(login.headers.get("location")!);
  r.setNonce(target.searchParams.get("nonce")!);
  const loginCookie = valueOf(cookieOf(login, "mr_login"));
  const cb = await fetch(`${r.base}/auth/callback?code=abc&state=${target.searchParams.get("state")}`, { redirect: "manual", headers: { cookie: `mr_login=${loginCookie}` } });
  return { login, cb, loginCookie, state: target.searchParams.get("state")! };
}
const post = (r: Rig, path: string, session?: string, body: unknown = {}, headers: Record<string, string> = {}) =>
  fetch(`${r.base}${path}`, { method: "POST", headers: { origin: ORIGIN, "content-type": "application/json", ...(session ? { cookie: `mr_session=${session}` } : {}), ...headers }, body: JSON.stringify(body) });

test("login redirects to the provider with PKCE and a browser-bound, single-purpose cookie", async () => {
  const r = await rig();
  try {
    const res = await fetch(`${r.base}/auth/login`, { redirect: "manual" });
    assert.equal(res.status, 302);
    const u = new URL(res.headers.get("location")!);
    assert.equal(u.searchParams.get("code_challenge_method"), "S256");
    assert.equal(u.searchParams.get("acr_values"), "2");
    const c = cookieOf(res, "mr_login");
    for (const need of ["HttpOnly", "Secure", "SameSite=Lax", "Path=/auth", "Max-Age=600"]) assert.ok(c.includes(need), `${need}: ${c}`);
    assert.equal(res.headers.get("cache-control"), "no-store");
  } finally { await r.stop(); }
});

test("a full sign-in sets a strict HttpOnly session cookie and returns to the fixed address, exposing no secret", async () => {
  const r = await rig();
  try {
    const { cb } = await signInVia(r as never);
    assert.equal(cb.status, 302);
    assert.equal(cb.headers.get("location"), `${ORIGIN}/home`);
    const s = cookieOf(cb, "mr_session");
    for (const need of ["HttpOnly", "Secure", "SameSite=Strict", "Path=/auth"]) assert.ok(s.includes(need), `${need}: ${s}`);
    assert.ok(valueOf(s).startsWith(`${SESSION}.`));
    assert.ok(cookieOf(cb, "mr_login").includes("Max-Age=0"), "the login cookie is cleared");
    assert.ok(!(await cb.text()).includes("s3cret"));
  } finally { await r.stop(); }
});

test("a callback is refused without the cookie from the same browser, after use, and on a wrong state; the provider is not contacted", async () => {
  const r = await rig();
  try {
    const first = await signInVia(r as never);
    assert.equal(r.calls.exchange, 1);
    const again = await fetch(`${r.base}/auth/callback?code=abc&state=${first.state}`, { redirect: "manual", headers: { cookie: `mr_login=${first.loginCookie}` } });
    assert.equal(again.status, 401, "single use");
    const none = await fetch(`${r.base}/auth/callback?code=abc&state=${first.state}`, { redirect: "manual" });
    assert.equal(none.status, 401, "no cookie");
    const login = await fetch(`${r.base}/auth/login`, { redirect: "manual" });
    const bad = await fetch(`${r.base}/auth/callback?code=abc&state=forged`, { redirect: "manual", headers: { cookie: `mr_login=${valueOf(cookieOf(login, "mr_login"))}` } });
    assert.equal(bad.status, 401, "state mismatch");
    assert.deepEqual(await bad.json(), { error: "sign-in failed" });
    assert.equal(r.calls.exchange, 1, "no code was exchanged for any refused callback");
    const withError = await fetch(`${r.base}/auth/callback?error=access_denied`, { redirect: "manual", headers: { cookie: `mr_login=${valueOf(cookieOf(await fetch(`${r.base}/auth/login`, { redirect: "manual" }), "mr_login"))}` } });
    assert.equal(withError.status, 401);
  } finally { await r.stop(); }
});

test("an id token that fails verification yields the same generic refusal and no session cookie", async () => {
  const r = await rig({}, { aud: "someone-else" });
  try {
    const { cb } = await signInVia(r as never);
    assert.equal(cb.status, 401);
    assert.deepEqual(await cb.json(), { error: "sign-in failed" });
    assert.equal(cookieOf(cb, "mr_session"), "");
  } finally { await r.stop(); }
});

test("state-changing routes need the exact origin and a JSON body within the size limit", async () => {
  const r = await rig();
  try {
    const { cb } = await signInVia(r as never);
    const session = valueOf(cookieOf(cb, "mr_session"));
    for (const path of ["/auth/refresh", "/auth/logout", "/auth/tenant"]) {
      assert.equal((await post(r, path, session, {}, { origin: "https://evil.example" })).status, 403, `${path} wrong origin`);
      const noOrigin = await fetch(`${r.base}${path}`, { method: "POST", headers: { "content-type": "application/json", cookie: `mr_session=${session}` }, body: "{}" });
      assert.equal(noOrigin.status, 403, `${path} no origin`);
      assert.equal((await post(r, path, session, {}, { "content-type": "application/x-www-form-urlencoded" })).status, 400, `${path} form post`);
      assert.equal((await post(r, path, session, { pad: "x".repeat(5000) })).status, 400, `${path} oversized`);
    }
    assert.ok(r.live.size === 1, "the session was untouched by every refused request");
  } finally { await r.stop(); }
});

test("refresh rotates the cookie; the old token stops working; logout ends the session and always clears the cookie", async () => {
  const r = await rig();
  try {
    const { cb } = await signInVia(r as never);
    const s1 = valueOf(cookieOf(cb, "mr_session"));
    const ref = await post(r, "/auth/refresh", s1);
    assert.equal(ref.status, 204);
    const s2 = valueOf(cookieOf(ref, "mr_session"));
    assert.notEqual(s1, s2);
    assert.equal((await post(r, "/auth/refresh", s1)).status, 401, "the rotated token is dead");
    const out = await post(r, "/auth/logout", s2);
    assert.equal(out.status, 204);
    assert.ok(cookieOf(out, "mr_session").includes("Max-Age=0"));
    assert.equal(r.live.size, 0);
    const again = await post(r, "/auth/logout", s2);
    assert.equal(again.status, 204, "logout is idempotent");
    assert.ok(cookieOf(again, "mr_session").includes("Max-Age=0"));
    assert.equal((await post(r, "/auth/logout", undefined)).status, 204, "no cookie at all still clears and succeeds");
  } finally { await r.stop(); }
});

test("selecting a tenant needs a live session, an exact tenant id, and carries the session's assurance into the token", async () => {
  const r = await rig({}, { amr: ["pwd", "otp"], acr: "2" });
  try {
    const { cb } = await signInVia(r as never);
    const session = valueOf(cookieOf(cb, "mr_session"));
    const ok = await post(r, "/auth/tenant", session, { tenantId: TENANT });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { token: `tok:${TENANT}:${PRINCIPAL}:true` }, "an mfa session yields an mfa token");
    assert.equal((await post(r, "/auth/tenant", `${SESSION}.${"x".repeat(43)}`, { tenantId: TENANT })).status, 401, "unknown secret");
    assert.equal((await post(r, "/auth/tenant", undefined, { tenantId: TENANT })).status, 400, "no cookie");
    for (const bad of [{}, { tenantId: 5 }, { tenantId: "not-a-uuid" }, { tenantId: "AAAAAAAA-AAAA-4AAA-8AAA-AAAAAAAAAAAA" }, null, []]) {
      assert.equal((await post(r, "/auth/tenant", session, bad)).status, 400, JSON.stringify(bad));
    }
    const other = await post(r, "/auth/tenant", session, { tenantId: "44444444-4444-4444-8444-444444444444" });
    assert.equal(other.status, 403);
    assert.deepEqual(await other.json(), { error: "tenant not available" });
  } finally { await r.stop(); }
});

test("a password-only session yields a token without mfa", async () => {
  const r = await rig();
  try {
    const { cb } = await signInVia(r as never);
    const res = await post(r, "/auth/tenant", valueOf(cookieOf(cb, "mr_session")), { tenantId: TENANT });
    assert.deepEqual(await res.json(), { token: `tok:${TENANT}:${PRINCIPAL}:false` });
  } finally { await r.stop(); }
});

test("unknown paths and wrong methods are refused; a failing dependency answers a fixed error with no detail", async () => {
  const r = await rig({ tenants: { tenantState: async () => { throw new Error("db password=hunter2"); }, membershipStatus: async () => "active", mintToken: () => "x" },
    sessions: { lookup: async () => { throw new Error("connection string postgres://u:pw@h/db"); } } });
  try {
    assert.equal((await fetch(`${r.base}/nothing`)).status, 404);
    assert.equal((await fetch(`${r.base}/auth/login`, { method: "POST" })).status, 405);
    assert.equal((await fetch(`${r.base}/auth/refresh`)).status, 405);
    const res = await post(r, "/auth/tenant", `${SESSION}.${"y".repeat(43)}`, { tenantId: TENANT });
    assert.equal(res.status, 500);
    const text = await res.text();
    assert.equal(text, JSON.stringify({ error: "error" }));
    assert.ok(!/hunter2|postgres:|pw@/.test(text));
  } finally { await r.stop(); }
});

test("requests beyond the limit are refused with 429 and do no work", async () => {
  const r = await rig({ limiter: createLimiter({ max: 3, windowMs: 60_000 }) });
  try {
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await fetch(`${r.base}/auth/login`, { redirect: "manual" })).status);
    assert.deepEqual(codes, [302, 302, 302, 429, 429]);
  } finally { await r.stop(); }
});

test("the limiter resets per window, counts keys separately and never grows past its cap", () => {
  let t = 0;
  const l = createLimiter({ max: 2, windowMs: 1000, maxKeys: 3, now: () => t });
  assert.deepEqual([l.allow("a"), l.allow("a"), l.allow("a")], [true, true, false]);
  assert.equal(l.allow("b"), true);
  t = 1000;
  assert.equal(l.allow("a"), true, "a new window starts");
  for (const k of ["c", "d", "e", "f", "g"]) assert.equal(l.allow(k), true);
  assert.equal(l.allow("g"), true);
  assert.equal(l.allow("g"), false, "the newest key keeps its count even when old keys are dropped");
  assert.throws(() => createLimiter({ max: 0, windowMs: 1 }));
});

test("pending logins are single use, expire, and a full store refuses new ones instead of evicting", () => {
  let t = 0, n = 0;
  const s = createPendingStore<string>({ ttlMs: 100, max: 2, newId: () => `id${n++}`, now: () => t });
  const a = s.put("A")!, b = s.put("B")!;
  assert.equal(s.put("C"), undefined, "full");
  assert.equal(s.take(a), "A");
  assert.equal(s.take(a), undefined, "single use");
  assert.equal(s.take("nope"), undefined);
  t = 100;
  assert.equal(s.take(b), undefined, "expired");
  assert.ok(s.put("D"), "expired entries free space");
});

test("behind a trusted proxy each caller has their own rate limit, and only the proxy's entry is believed", async () => {
  const r = await rig({ trustProxy: true, limiter: createLimiter({ max: 1, windowMs: 60_000 }) });
  try {
    const login = async (forwarded: string) => (await fetch(`${r.base}/auth/login`, { redirect: "manual", headers: { "x-forwarded-for": forwarded } })).status;
    assert.equal(await login("203.0.113.1"), 302);
    assert.equal(await login("203.0.113.2"), 302);
    assert.equal(await login("198.51.100.9, 203.0.113.1"), 429, "what the caller put first does not buy a new bucket");
  } finally { await r.stop(); }
});
test("without a trusted proxy the header is ignored", async () => {
  const r = await rig({ limiter: createLimiter({ max: 1, windowMs: 60_000 }) });
  try {
    const login = async (forwarded: string) => (await fetch(`${r.base}/auth/login`, { redirect: "manual", headers: { "x-forwarded-for": forwarded } })).status;
    assert.equal(await login("203.0.113.1"), 302);
    assert.equal(await login("203.0.113.2"), 429);
  } finally { await r.stop(); }
});
