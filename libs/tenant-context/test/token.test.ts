import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mintTenantToken, verifyTenantToken, MAX_TTL_SECONDS } from "../src/token.ts";

const TENANT = "aaaaaaaa-0000-0000-0000-000000000000";
const KEY = Buffer.alloc(32, 7);
const NOW = 1_800_000_000;
const mint = (over = {}) =>
  mintTenantToken({ tenantId: TENANT, kid: "k1", key: KEY, now: NOW, ...over });
const verify = (token: string, over = {}) =>
  verifyTenantToken(token, { keys: { k1: KEY }, now: NOW + 1, ...over });

test("a freshly minted token verifies and returns its tenant", () => {
  assert.deepEqual(verify(mint()), { ok: true, tenantId: TENANT });
});

test("the token carries kid, iat, exp, jti and aud=mr-db, and exp-iat is 60 s by default", () => {
  const claims = JSON.parse(Buffer.from(mint().split(".")[0] ?? "", "base64url").toString());
  assert.equal(claims.tid, TENANT);
  assert.equal(claims.kid, "k1");
  assert.equal(claims.iat, NOW);
  assert.equal(claims.exp, NOW + MAX_TTL_SECONDS);
  assert.equal(claims.aud, "mr-db");
  assert.match(claims.jti, /^[0-9a-f-]{36}$/);
});

test("two tokens for the same tenant have different jti", () => {
  assert.notEqual(mint().split(".")[0], mint().split(".")[0]);
});

test("minting refuses a lifetime above 60 s", () => {
  assert.throws(() => mint({ ttlSeconds: MAX_TTL_SECONDS + 1 }), /ttl/i);
});

test("minting refuses a non-positive lifetime", () => {
  assert.throws(() => mint({ ttlSeconds: 0 }), /ttl/i);
});

test("minting refuses a tenant id that is not a UUID", () => {
  assert.throws(() => mint({ tenantId: "x' OR '1'='1" }), /tenant/i);
});

test("minting refuses a key shorter than 32 bytes", () => {
  assert.throws(() => mint({ key: Buffer.alloc(16, 1) }), /key/i);
});

test("a tampered payload is rejected", () => {
  const [payload = "", sig = ""] = mint().split(".");
  const claims = JSON.parse(Buffer.from(payload, "base64url").toString());
  claims.tid = "bbbbbbbb-0000-0000-0000-000000000000";
  const forged = Buffer.from(JSON.stringify(claims)).toString("base64url") + "." + sig;
  assert.deepEqual(verify(forged), { ok: false, reason: "bad-signature" });
});

test("a token signed with another key is rejected", () => {
  const other = mint({ key: Buffer.alloc(32, 9) });
  assert.deepEqual(verify(other), { ok: false, reason: "bad-signature" });
});

test("an unknown kid is rejected", () => {
  assert.deepEqual(verify(mint({ kid: "k9" })), { ok: false, reason: "unknown-kid" });
});

test("an expired token is rejected", () => {
  assert.deepEqual(verify(mint(), { now: NOW + MAX_TTL_SECONDS + 1 }), { ok: false, reason: "expired" });
});

test("a token issued more than 5 s in the future is rejected", () => {
  assert.deepEqual(verify(mint(), { now: NOW - 6 }), { ok: false, reason: "not-yet-valid" });
});

test("a correctly signed token for another audience is rejected", () => {
  const payload = Buffer.from(JSON.stringify({
    tid: TENANT, kid: "k1", iat: NOW, exp: NOW + 30, jti: "00000000-0000-4000-8000-000000000000", aud: "other",
  })).toString("base64url");
  const sig = createHmac("sha256", KEY).update(payload).digest("base64url");
  assert.deepEqual(verify(`${payload}.${sig}`), { ok: false, reason: "bad-audience" });
});

test("garbage, empty and wrongly shaped tokens are rejected, never thrown", () => {
  for (const t of ["", ".", "a.b.c", "not a token", "%%%.%%%"]) {
    assert.deepEqual(verify(t), { ok: false, reason: "malformed" }, JSON.stringify(t));
  }
});

test("no failure reason or error text contains key material", () => {
  const hex = KEY.toString("hex");
  const b64 = KEY.toString("base64");
  for (const t of [mint({ key: Buffer.alloc(32, 9) }), "junk"]) {
    const text = JSON.stringify(verify(t));
    assert.ok(!text.includes(hex) && !text.includes(b64));
  }
  try { mint({ key: Buffer.alloc(16, 7) }); } catch (e) {
    assert.ok(!String(e).includes(Buffer.alloc(16, 7).toString("hex")));
  }
});

const PRINCIPAL = "bbbbbbbb-0000-0000-0000-000000000000";

test("a token minted with a principal carries it as sub and verification returns it", () => {
  const token = mint({ principalId: PRINCIPAL });
  const claims = JSON.parse(Buffer.from(token.split(".")[0] ?? "", "base64url").toString());
  assert.equal(claims.sub, PRINCIPAL);
  assert.deepEqual(verify(token), { ok: true, tenantId: TENANT, principalId: PRINCIPAL });
});

test("a token without a principal has no sub claim", () => {
  const claims = JSON.parse(Buffer.from(mint().split(".")[0] ?? "", "base64url").toString());
  assert.ok(!("sub" in claims));
});

test("a principal that is not a lowercase UUID is refused at minting", () => {
  for (const bad of ["", "not-a-uuid", PRINCIPAL.toUpperCase(), `${PRINCIPAL} `]) {
    assert.throws(() => mint({ principalId: bad }), /principalId/);
  }
});

test("a correctly signed token whose sub is not a UUID is rejected as malformed", () => {
  const payload = Buffer.from(
    JSON.stringify({ tid: TENANT, sub: "someone@example.test", kid: "k1", iat: NOW, exp: NOW + 30, aud: "mr-db" }),
  ).toString("base64url");
  const sig = createHmac("sha256", KEY).update(payload).digest("base64url");
  assert.deepEqual(verify(`${payload}.${sig}`), { ok: false, reason: "malformed" });
});

test("an mfa claim is carried only with a principal, only as true, and is returned on verification", () => {
  const token = mint({ principalId: PRINCIPAL, mfa: true });
  assert.equal(JSON.parse(Buffer.from(token.split(".")[0] ?? "", "base64url").toString()).mfa, true);
  assert.deepEqual(verify(token), { ok: true, tenantId: TENANT, principalId: PRINCIPAL, mfa: true });
  assert.ok(!("mfa" in JSON.parse(Buffer.from(mint({ principalId: PRINCIPAL, mfa: false }).split(".")[0] ?? "", "base64url").toString())));
  assert.throws(() => mint({ mfa: true }), /mfa needs a principal/);
  assert.throws(() => mint({ principalId: PRINCIPAL, mfa: "yes" as unknown as boolean }), /mfa/);
});
test("a correctly signed token with a malformed mfa claim is rejected", () => {
  for (const mfa of [false, "true", 1, null, {}]) {
    const payload = Buffer.from(JSON.stringify({ tid: TENANT, sub: PRINCIPAL, mfa, kid: "k1", iat: NOW, exp: NOW + 30, aud: "mr-db" })).toString("base64url");
    const sig = createHmac("sha256", KEY).update(payload).digest("base64url");
    assert.deepEqual(verify(`${payload}.${sig}`), { ok: false, reason: "malformed" }, JSON.stringify(mfa));
  }
  const noSub = Buffer.from(JSON.stringify({ tid: TENANT, mfa: true, kid: "k1", iat: NOW, exp: NOW + 30, aud: "mr-db" })).toString("base64url");
  assert.deepEqual(verify(`${noSub}.${createHmac("sha256", KEY).update(noSub).digest("base64url")}`), { ok: false, reason: "malformed" });
});
