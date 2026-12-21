import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { signIn, refreshSession, signOut, GENERIC_REFUSAL, type SignInPorts, type VerifiedAssertion, type RefreshStatus } from "../api/index.ts";

const SID = "11111111-1111-4111-8111-111111111111";
const NOW = 10_000;
const assertion: VerifiedAssertion = { provider: "keycloak", subject: "kc-1", authenticatedAt: NOW - 5, mfa: true };
const sha = (s: string) => createHash("sha256").update(s).digest("hex");

function ports(over: Partial<SignInPorts> = {}) {
  const log: { opened: Parameters<SignInPorts["openSession"]>[0][]; rotated: [string, string, string][] } = { opened: [], rotated: [] };
  const p: SignInPorts = {
    findLink: async () => ({ principalId: "p1", linkState: "active", principalState: "active" }),
    openSession: async (i) => { log.opened.push(i); return SID; },
    rotate: async (sid, a, b) => { log.rotated.push([sid, a, b]); return "ok"; },
    revoke: async () => true,
    ...over,
  };
  return { p, log };
}

test("a linked, active identity gets a session; only the digest of the secret reaches storage", async () => {
  const { p, log } = ports();
  const r = await signIn(p, { assertion, now: NOW });
  assert.ok(r.ok);
  assert.equal(r.assurance, "mfa");
  const [id, secret] = r.refreshToken.split(".") as [string, string];
  assert.equal(id, SID);
  assert.equal(log.opened[0]?.refreshHash, sha(secret));
  assert.ok(!JSON.stringify(log.opened).includes(secret));
  assert.equal(log.opened[0]?.absoluteSeconds, 8 * 3600);
  assert.equal(log.opened[0]?.idleSeconds, 1800);
});
test("an unlinked, disabled or stale identity gets no session and the generic message", async () => {
  for (const [name, over, a] of [
    ["unlinked", { findLink: async () => undefined }, assertion],
    ["disabled", { findLink: async () => ({ principalId: "p1", linkState: "active", principalState: "disabled" }) }, assertion],
    ["stale", {}, { ...assertion, authenticatedAt: NOW - 1000 }],
  ] as const) {
    const { p, log } = ports(over);
    const r = await signIn(p, { assertion: a, now: NOW });
    assert.ok(!r.ok, name);
    assert.equal(r.publicMessage, GENERIC_REFUSAL);
    assert.equal(log.opened.length, 0, name);
  }
});
test("a failing store refuses and creates nothing", async () => {
  const r = await signIn(ports({ findLink: async () => { throw new Error("db down"); } }).p, { assertion, now: NOW });
  assert.ok(!r.ok && r.publicMessage === GENERIC_REFUSAL);
  const r2 = await signIn(ports({ openSession: async () => { throw new Error("db down"); } }).p, { assertion, now: NOW });
  assert.ok(!r2.ok);
});
test("refresh sends digests, returns a new secret for the same session, and never the old one", async () => {
  const { p, log } = ports();
  const old = `${SID}.${"o".repeat(43)}`;
  const r = await refreshSession(p, old);
  assert.ok(r.ok);
  const [id, next] = r.refreshToken.split(".") as [string, string];
  assert.equal(id, SID);
  assert.notEqual(next, "o".repeat(43));
  assert.deepEqual(log.rotated[0], [SID, sha("o".repeat(43)), sha(next)]);
});
test("every non-ok status is passed through as a refusal with no token", async () => {
  for (const status of ["replay", "expired", "revoked", "unknown"] as RefreshStatus[]) {
    const r = await refreshSession(ports({ rotate: async () => status }).p, `${SID}.${"o".repeat(43)}`);
    assert.deepEqual(r, { ok: false, reason: status });
  }
  assert.deepEqual(await refreshSession(ports({ rotate: async () => { throw new Error("x"); } }).p, `${SID}.${"o".repeat(43)}`), { ok: false, reason: "dependency" });
});
test("malformed refresh tokens never touch storage", async () => {
  const { p, log } = ports();
  for (const t of ["", "nodot", `.${"o".repeat(43)}`, `not-a-uuid.${"o".repeat(43)}`, `${SID}.short`, `${SID}.${"o".repeat(200)}`, undefined as unknown as string]) {
    assert.deepEqual(await refreshSession(p, t), { ok: false, reason: "malformed" });
  }
  assert.equal(log.rotated.length, 0);
});

test("logout presents the digest of the current secret and reports whether a session ended", async () => {
  const seen: [string, string][] = [];
  const p = ports({ revoke: async (sid, h) => { seen.push([sid, h]); return true; } }).p;
  assert.deepEqual(await signOut(p, `${SID}.${"o".repeat(43)}`), { ok: true });
  assert.deepEqual(seen, [[SID, sha("o".repeat(43))]]);
  assert.deepEqual(await signOut(ports({ revoke: async () => false }).p, `${SID}.${"o".repeat(43)}`), { ok: false });
});
test("logout with a malformed token or a failing store ends nothing and does not throw", async () => {
  let calls = 0;
  const p = ports({ revoke: async () => { calls++; throw new Error("db down"); } }).p;
  for (const t of ["", "nodot", `${SID}.short`, undefined as unknown as string]) assert.deepEqual(await signOut(p, t), { ok: false });
  assert.equal(calls, 0);
  assert.deepEqual(await signOut(p, `${SID}.${"o".repeat(43)}`), { ok: false });
});
