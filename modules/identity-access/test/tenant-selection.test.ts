import { test } from "node:test";
import assert from "node:assert/strict";
import { selectTenant, type SelectionPorts } from "../api/index.ts";

const ports = (o: Partial<SelectionPorts> = {}): SelectionPorts => ({
  tenantState: async () => "active", membershipStatus: async () => "active", mintToken: (t, p, m) => `token:${t}:${p}:${m}`, ...o,
});
const pick = (p: SelectionPorts, principalId = "p1", tenantId = "t1", assurance: "password" | "mfa" = "password") =>
  selectTenant(p, { principalId, tenantId, assurance });

test("an active member of an active tenant gets a token for exactly that tenant and principal", async () =>
  assert.deepEqual(await pick(ports()), { ok: true, token: ["token", "t1", "p1", "false"].join(":") }));
test("no token is minted unless both tenant and membership are exactly active", async () => {
  let minted = 0;
  const mint = () => { minted++; return "x"; };
  for (const bad of ["suspended", "invited", "revoked", "", undefined]) {
    assert.equal((await pick(ports({ membershipStatus: async () => bad, mintToken: mint }))).ok, false);
    assert.equal((await pick(ports({ tenantState: async () => bad, mintToken: mint }))).ok, false);
  }
  assert.equal(minted, 0);
});
test("every refusal reads the same, so tenant existence is not revealed", async () => {
  const a = await pick(ports({ tenantState: async () => undefined }));
  const b = await pick(ports({ membershipStatus: async () => undefined }));
  assert.ok(!a.ok && !b.ok); assert.equal(a.publicMessage, b.publicMessage);
});
test("a failing dependency refuses rather than minting", async () => {
  assert.equal((await pick(ports({ tenantState: async () => { throw new Error("db down"); } }))).ok, false);
  assert.equal((await pick(ports({ membershipStatus: async () => { throw new Error("db down"); } }))).ok, false);
});
test("missing input is refused", async () => { assert.equal((await pick(ports(), "", "t1")).ok, false); assert.equal((await pick(ports(), "p1", "")).ok, false); });
test("the token carries mfa only when the session used a second factor, and an unknown level is refused", async () => {
  assert.deepEqual(await pick(ports(), "p1", "t1", "mfa"), { ok: true, token: ["token", "t1", "p1", "true"].join(":") });
  let minted = 0;
  for (const bad of ["MFA", "", "none", undefined, null, 2]) {
    const r = await selectTenant(ports({ mintToken: () => { minted++; return "x"; } }), { principalId: "p1", tenantId: "t1", assurance: bad as never });
    assert.equal(r.ok, false, String(bad));
  }
  assert.equal(minted, 0);
});
