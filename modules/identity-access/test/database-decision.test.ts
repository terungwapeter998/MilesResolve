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

test("a step-up answer from the database is passed through, and denials are recorded only for recordable outcomes", async () => {
  const { decideInDatabase, recordDenial } = await import("../api/index.ts");
  const answer = (decision: string) => ({ query: async () => ({ rows: [{ decision }] }) }) as never;
  assert.equal((await decideInDatabase(answer("REQUIRE_STEP_UP"), "role.assign")).kind, "REQUIRE_STEP_UP");
  assert.equal((await decideInDatabase(answer("ALLOW "), "role.assign")).kind, "POLICY_UNAVAILABLE");
  const calls: unknown[][] = [];
  const tx = { query: async (_t: string, v: unknown[]) => { calls.push(v); return { rows: [] }; } } as never;
  assert.equal(await recordDenial(tx, "role.assign", "DENY"), true);
  assert.equal(await recordDenial(tx, "role.assign", "REQUIRE_STEP_UP"), true);
  assert.equal(await recordDenial(tx, "role.assign", "ALLOW"), false);
  assert.equal(await recordDenial(tx, "nope.nothing", "DENY"), false);
  assert.equal(calls.length, 2);
  assert.equal(await recordDenial({ query: async () => { throw new Error("down"); } } as never, "role.assign", "DENY"), false);
});
