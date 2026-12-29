import { test } from "node:test";
import assert from "node:assert/strict";
import { verifyIdToken, type OidcVerifyConfig, type Jwk } from "../api/index.ts";
import { rsa, ec, token, unsigned, hs256WithPublicKeyAsSecret, goodClaims, ISSUER, CLIENT, NOW } from "./oidc-fixture.ts";

const R = rsa("r1");
const E = ec("e1");
const config: OidcVerifyConfig = { provider: "keycloak", issuer: ISSUER, clientId: CLIENT };
const keys: Jwk[] = [R.jwk, E.jwk];
const check = (t: string, over: Partial<{ keys: Jwk[]; config: OidcVerifyConfig; nonce: string; now: number }> = {}) =>
  verifyIdToken({ token: t, config: over.config ?? config, keys: over.keys ?? keys, expectedNonce: over.nonce ?? "n1", now: over.now ?? NOW });
const refused = (t: string, why: RegExp, over?: Parameters<typeof check>[1]) => {
  const r = check(t, over);
  assert.equal(r.ok, false, "must be refused");
  if (!r.ok) assert.match(r.internalReason, why);
};

test("a genuine RS256 and a genuine ES256 token are accepted and become an assertion", () => {
  for (const t of [token(R, "RS256"), token(E, "ES256")]) {
    const r = check(t);
    assert.ok(r.ok);
    assert.deepEqual(r.assertion, { provider: "keycloak", subject: "kc-sub-1", authenticatedAt: NOW - 5, mfa: false });
  }
});
test("mfa is true only when the provider says a second factor was used", () => {
  const mfa = (amr: unknown) => { const r = check(token(R, "RS256", goodClaims({ amr }))); assert.ok(r.ok); return r.assertion.mfa; };
  assert.equal(mfa(["pwd"]), false);
  assert.equal(mfa(["pwd", "otp"]), true);
  assert.equal(mfa(["hwk"]), true);
  assert.equal(mfa("otp"), false);
  assert.equal(mfa(undefined), false);
  assert.equal(mfa(["x", 5]), false);
});
test("an altered payload or a signature from another key is a bad signature", () => {
  const good = token(R, "RS256");
  const [h, , s] = good.split(".") as [string, string, string];
  const forgedPayload = Buffer.from(JSON.stringify(goodClaims({ sub: "admin" }))).toString("base64url");
  refused(`${h}.${forgedPayload}.${s}`, /bad signature/);
  refused(token({ ...rsa("r1"), jwk: R.jwk }, "RS256"), /bad signature/);
});
test("alg none and algorithm confusion are refused", () => {
  refused(unsigned(), /malformed/); // empty signature
  refused(`${unsigned()}AAAA`, /algorithm not allowed/); // alg none with a made-up signature
  refused(hs256WithPublicKeyAsSecret(R), /algorithm not allowed/);
  refused(token(R, "RS256", goodClaims(), { alg: "RS384" }), /algorithm not allowed/);
  refused(token(E, "ES256"), /algorithm not allowed/, { config: { ...config, algs: ["RS256"] } });
});
test("the key must be present, unique, for signing, of the right type and strong enough", () => {
  refused(token(rsa("other"), "RS256"), /unknown key id/);
  refused(token(R, "RS256"), /ambiguous key id/, { keys: [R.jwk, { ...R.jwk }] });
  refused(token(R, "RS256", goodClaims(), { kid: undefined }), /no key id|unknown key id/);
  refused(token(R, "RS256"), /not for signatures/, { keys: [{ ...R.jwk, use: "enc" }] });
  refused(token(R, "RS256"), /algorithm does not match/, { keys: [{ ...R.jwk, alg: "RS512" }] });
  const { alg: _declared, ...undeclared } = E.jwk;
  refused(token(E, "ES256", goodClaims(), { alg: "RS256" }), /key type does not match/, { keys: [undeclared] });
  refused(token(E, "ES256", goodClaims(), { alg: "RS256" }), /key algorithm does not match/);
  const weak = rsa("w1", 1024);
  refused(token(weak, "RS256"), /shorter than 2048/, { keys: [weak.jwk] });
});
test("issuer, audience and authorized party must match exactly", () => {
  refused(token(R, "RS256", goodClaims({ iss: `${ISSUER}/` })), /wrong issuer/);
  refused(token(R, "RS256", goodClaims({ aud: "other-client" })), /wrong audience/);
  refused(token(R, "RS256", goodClaims({ aud: [CLIENT, "other"], azp: undefined })), /multiple audiences/);
  assert.ok(check(token(R, "RS256", goodClaims({ aud: [CLIENT, "other"] }))).ok);
  refused(token(R, "RS256", goodClaims({ azp: "other-client" })), /authorized party/);
});
test("expiry has a small fixed skew and issuing in the future is refused", () => {
  assert.ok(check(token(R, "RS256", goodClaims({ exp: NOW - 29 }))).ok);
  refused(token(R, "RS256", goodClaims({ exp: NOW - 30 })), /expired/);
  refused(token(R, "RS256", goodClaims({ iat: NOW + 61 })), /future/);
  refused(token(R, "RS256", goodClaims({ exp: undefined })), /time claims/);
  refused(token(R, "RS256", goodClaims({ iat: "now" })), /time claims/);
});
test("the nonce must be the one we issued; a missing or empty one never matches", () => {
  refused(token(R, "RS256", goodClaims({ nonce: "other" })), /nonce/);
  refused(token(R, "RS256", goodClaims({ nonce: undefined })), /nonce/);
  refused(token(R, "RS256", goodClaims({ nonce: "" })), /nonce/, { nonce: "" });
});
test("the subject must be a non-empty string that fits the database", () => {
  for (const sub of [undefined, "", 5, "x".repeat(256), null]) refused(token(R, "RS256", goodClaims({ sub })), /bad subject/);
  assert.ok(check(token(R, "RS256", goodClaims({ sub: "x".repeat(255) }))).ok);
});
test("malformed, oversized and extension-bearing tokens are refused without throwing", () => {
  for (const t of ["", "a.b", "a.b.c.d", "!!.!!.!!", `${"a".repeat(20_000)}.b.c`, "e30.e30."]) refused(t, /.+/);
  refused(token(R, "RS256", goodClaims(), { crit: ["exp"] }), /critical/);
  refused((undefined as unknown) as string, /missing/);
});
test("a refusal never contains the token or key material", () => {
  const t = token(R, "RS256", goodClaims({ iss: "https://evil.test" }));
  const r = check(t);
  assert.ok(!r.ok);
  assert.ok(!r.internalReason.includes(t) && !r.internalReason.includes(String(R.jwk.n)));
});

test("an acr level counts as multi-factor only when configured to, and never by default", () => {
  const level = (acr: unknown, mfaAcrValues?: string[]) => {
    const cfg: OidcVerifyConfig = mfaAcrValues ? { ...config, mfaAcrValues } : config;
    const r = check(token(R, "RS256", goodClaims({ acr })), { config: cfg }); assert.ok(r.ok); return r.assertion.mfa;
  };
  assert.equal(level("2"), false);               // not configured: a level means nothing
  assert.equal(level("2", ["2"]), true);
  assert.equal(level("1", ["2"]), false);
  assert.equal(level(2, ["2"]), false);          // must be the exact string
  assert.equal(level(undefined, ["2"]), false);
  assert.equal(level("20", ["2"]), false);
});
