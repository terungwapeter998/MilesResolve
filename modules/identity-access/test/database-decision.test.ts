import { test } from "node:test";
import assert from "node:assert/strict";
import { decideInDatabase } from "../api/index.ts";

const tx = (answer: () => unknown) => ({ query: async () => answer() });

test("a database ALLOW, DENY, INVALID_PRINCIPAL and POLICY_UNAVAILABLE pass through", async () => {
  for (const k of ["ALLOW", "DENY", "INVALID_PRINCIPAL", "POLICY_UNAVAILABLE"]) {
    assert.equal((await decideInDatabase(tx(() => ({ rows: [{ decision: k }] })), "role.assign")).kind, k);
  }
});
test("anything unexpected fails closed to POLICY_UNAVAILABLE", async () => {
  const bad = [{ rows: [] }, { rows: [{}] }, { rows: [{ decision: "allow" }] }, { rows: [{ decision: "REQUIRE_APPROVAL" }] },
    { rows: [{ decision: "ALLOW" }, { decision: "ALLOW" }] }, null, undefined, "ALLOW", {}];
  for (const answer of bad) assert.equal((await decideInDatabase(tx(() => answer), "role.assign")).kind, "POLICY_UNAVAILABLE");
});
test("a thrown error (bad token, suspended tenant, lost connection) is never an ALLOW", async () => {
  const r = await decideInDatabase(tx(() => { throw new Error("tenant rejected: not-active"); }), "role.assign");
  assert.equal(r.kind, "POLICY_UNAVAILABLE");
  assert.ok(!r.reason.includes("tenant rejected"));
});
test("an unknown permission is refused before the database is asked", async () => {
  let called = false;
  const r = await decideInDatabase(tx(() => { called = true; return { rows: [{ decision: "ALLOW" }] }; }), "role.*");
  assert.equal(r.kind, "POLICY_UNAVAILABLE"); assert.equal(called, false);
});
