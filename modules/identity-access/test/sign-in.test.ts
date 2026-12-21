import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveSignIn, GENERIC_REFUSAL, type VerifiedAssertion, type LinkedIdentity } from "../api/index.ts";

const NOW = 10_000;
const assertion = (o: Partial<VerifiedAssertion> = {}): VerifiedAssertion => ({ provider: "fake", subject: "sub-1", authenticatedAt: NOW - 10, mfa: false, ...o });
const link: LinkedIdentity = { principalId: "p1", linkState: "active", principalState: "active" };
const run = (a = assertion(), l: LinkedIdentity | "none" = link) =>
  resolveSignIn({ assertion: a, link: l === "none" ? undefined : l, now: NOW });

test("a fresh assertion for a linked, active identity authenticates", () => {
  assert.deepEqual(run(), { kind: "AUTHENTICATED", principalId: "p1", assurance: "password" });
  assert.equal((run(assertion({ mfa: true })) as { assurance: string }).assurance, "mfa");
});
test("an unlinked identity is refused: signing in never creates or links a principal", () => assert.equal(run(assertion(), "none").kind, "REFUSED"));
test("an unlinked external identity or a disabled principal is refused", () => {
  assert.equal(run(assertion(), { ...link, linkState: "unlinked" }).kind, "REFUSED");
  assert.equal(run(assertion(), { ...link, principalState: "disabled" }).kind, "REFUSED");
});
test("stale, future-dated and malformed assertions are refused", () => {
  for (const authenticatedAt of [NOW - 301, NOW + 61, NaN, Infinity]) assert.equal(run(assertion({ authenticatedAt })).kind, "REFUSED");
  assert.equal(run(assertion({ authenticatedAt: NOW - 300 })).kind, "AUTHENTICATED");
  assert.equal(run(assertion({ provider: "" })).kind, "REFUSED");
  assert.equal(run(assertion({ subject: "" })).kind, "REFUSED");
});
test("every refusal shows the same public message, whatever the cause", () => {
  const results = [run(assertion(), "none"), run(assertion(), { ...link, principalState: "disabled" }), run(assertion({ authenticatedAt: 0 }))];
  for (const r of results) { assert.equal(r.kind, "REFUSED"); assert.equal((r as { publicMessage: string }).publicMessage, GENERIC_REFUSAL); }
  assert.equal(new Set(results.map((r) => (r as { internalReason: string }).internalReason)).size, 3);
});
