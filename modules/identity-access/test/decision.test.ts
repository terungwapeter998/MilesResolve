import { test } from "node:test";
import assert from "node:assert/strict";
import { evaluate, allowed, type AccessContext } from "../api/index.ts";

const base: AccessContext = {
  permission: "role.assign", tenantState: "active", principalState: "active", membershipState: "active",
  roles: ["membership_manager"], assurance: "password",
};
const kind = (c: Partial<AccessContext>, policy?: Parameters<typeof evaluate>[1]) => evaluate({ ...base, ...c }, policy).kind;

test("a complete positive chain allows", () => assert.equal(kind({}), "ALLOW"));
test("a permission the roles do not carry is denied", () => assert.equal(kind({ permission: "role.revoke" }), "DENY"));
test("an unknown permission is POLICY_UNAVAILABLE, never allowed", () => {
  for (const p of ["", "*", "role.*", "role.assign ", "ROLE.ASSIGN", "nope.nope"]) assert.equal(kind({ permission: p }), "POLICY_UNAVAILABLE");
});
test("an unknown role contributes nothing", () => assert.equal(kind({ roles: ["root", "admin", "*"] }), "DENY"));
test("every missing context field yields INSUFFICIENT_CONTEXT", () => {
  for (const f of ["tenantState", "principalState", "membershipState", "roles"] as const) {
    const c: AccessContext = { ...base }; delete c[f];
    assert.equal(evaluate(c).kind, "INSUFFICIENT_CONTEXT", f);
  }
});
test("a tenant that is not active denies even a full administrator", () => {
  for (const s of ["provisioning", "suspended", "archived", "deleted", "", "ACTIVE"]) assert.equal(kind({ tenantState: s, roles: ["tenant_admin"] }), "DENY");
});
test("a principal or membership that is not exactly active is INVALID_PRINCIPAL", () => {
  for (const s of ["disabled", "invited", "suspended", "revoked", "", "Active"]) {
    assert.equal(kind({ principalState: s }), "INVALID_PRINCIPAL");
    assert.equal(kind({ membershipState: s }), "INVALID_PRINCIPAL");
  }
});
test("step-up and approval conditions apply only after the permission is held", () => {
  const policy = { "role.assign": { stepUp: true, approval: true } };
  assert.equal(kind({}, policy), "REQUIRE_STEP_UP");
  assert.equal(kind({ assurance: "mfa" }, policy), "REQUIRE_APPROVAL");
  assert.equal(kind({ assurance: "mfa", approved: true }, policy), "ALLOW");
  assert.equal(kind({ permission: "role.revoke" }, policy), "DENY");
  assert.equal(kind({ roles: ["member"] }, policy), "DENY");
});
test("only ALLOW counts as allowed", () => {
  assert.equal(allowed({ kind: "ALLOW", reason: "" }), true);
  for (const k of ["DENY", "REQUIRE_APPROVAL", "REQUIRE_STEP_UP", "INSUFFICIENT_CONTEXT", "POLICY_UNAVAILABLE", "INVALID_PRINCIPAL", "RESOURCE_UNAVAILABLE"] as const) {
    assert.equal(allowed({ kind: k, reason: "" }), false);
  }
});
