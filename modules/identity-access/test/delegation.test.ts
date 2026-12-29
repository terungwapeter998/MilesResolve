import { test } from "node:test";
import assert from "node:assert/strict";
import { delegate, authorizeDelegated, permissionsOf, MAX_DELEGATION_SECONDS } from "../api/index.ts";

const holds = permissionsOf(["membership_manager"]);
const mk = (over: Partial<Parameters<typeof delegate>[0]> = {}) =>
  delegate({ initiator: "u1", agent: "agent1", tenantId: "t1", initiatorHolds: holds, requested: ["membership.read"], now: 1000, ttlSeconds: 600, ...over });
const grant = () => { const r = mk(); assert.ok(r.ok); return r.delegation; };
const use = (over: Partial<Parameters<typeof authorizeDelegated>[0]> = {}) =>
  authorizeDelegated({ delegation: grant(), agent: "agent1", tenantId: "t1", permission: "membership.read", initiatorHoldsNow: holds, now: 1100, ...over }).kind;

test("a delegation within the initiator's permissions is created and allows its scope", () => assert.equal(use(), "ALLOW"));
test("a scope beyond what the initiator holds is refused, not silently narrowed", () => {
  for (const requested of [["role.revoke"], ["membership.read", "security_event.read"], ["*"], ["membership.*"]]) assert.equal(mk({ requested }).ok, false);
});
test("an empty scope, self-delegation and bad lifetimes are refused", () => {
  assert.equal(mk({ requested: [] }).ok, false);
  assert.equal(mk({ agent: "u1" }).ok, false);
  for (const ttlSeconds of [0, -1, 1.5, MAX_DELEGATION_SECONDS + 1, NaN]) assert.equal(mk({ ttlSeconds }).ok, false);
});
test("the agent acts only inside the delegated scope even if the initiator holds more", () => assert.equal(use({ permission: "role.assign" }), "DENY"));
test("it stops at expiry, on revocation, for another agent and for another tenant", () => {
  assert.equal(use({ now: 1600 }), "DENY");
  assert.equal(use({ now: 1599 }), "ALLOW");
  assert.equal(authorizeDelegated({ delegation: { ...grant(), revoked: true }, agent: "agent1", tenantId: "t1", permission: "membership.read", initiatorHoldsNow: holds, now: 1100 }).kind, "DENY");
  assert.equal(use({ agent: "agent2" }), "DENY");
  assert.equal(use({ tenantId: "t2" }), "DENY");
});
test("it is rechecked against the initiator now: a revoked permission ends the agent's authority", () => {
  assert.equal(use({ initiatorHoldsNow: permissionsOf(["member"]) }), "ALLOW");
  assert.equal(use({ initiatorHoldsNow: new Set() }), "DENY");
});
test("an unknown permission at use time is never allowed", () => assert.equal(use({ permission: "anything" }), "POLICY_UNAVAILABLE"));
