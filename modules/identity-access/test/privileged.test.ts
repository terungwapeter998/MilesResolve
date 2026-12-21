import { test } from "node:test";
import assert from "node:assert/strict";
import { privileged as pg } from "../api/index.ts";

const REASON = "customer escalation 4821, investigating failed sync";
const req = (over: Partial<Parameters<typeof pg.request>[0]> = {}) => {
  const r = pg.request({ kind: "standard", requester: "op1", tenantId: "t1", permissions: ["security_event.read"], reason: REASON, ...over });
  assert.ok(r.ok, JSON.stringify(r)); return r.value;
};
const active = () => { const r = pg.approve(req(), { approver: "sec1", now: 1000, seconds: 3600 }); assert.ok(r.ok); return r.value; };
const use = (over: Partial<Parameters<typeof pg.authorizeGrant>[0]> = {}) =>
  pg.authorizeGrant({ grant: active(), operator: "op1", tenantId: "t1", permission: "security_event.read", now: 2000, ...over }).kind;

test("a request needs a reason, one tenant, known permissions and no wildcard", () => {
  assert.equal(pg.request({ kind: "standard", requester: "op1", tenantId: "t1", permissions: ["security_event.read"], reason: "because" }).ok, false);
  assert.equal(pg.request({ kind: "standard", requester: "op1", tenantId: "", permissions: ["security_event.read"], reason: REASON }).ok, false);
  assert.equal(pg.request({ kind: "standard", requester: "op1", tenantId: "t1", permissions: [], reason: REASON }).ok, false);
  for (const p of ["*", "security_event.*", "unknown.thing"]) assert.equal(pg.request({ kind: "standard", requester: "op1", tenantId: "t1", permissions: [p], reason: REASON }).ok, false);
});
test("a request alone grants nothing", () => assert.equal(pg.authorizeGrant({ grant: req(), operator: "op1", tenantId: "t1", permission: "security_event.read", now: 2000 }).kind, "DENY"));
test("the requester cannot approve their own request", () => assert.equal(pg.approve(req(), { approver: "op1", now: 1000, seconds: 60 }).ok, false));
test("an approved grant allows exactly its tenant, permission and operator inside its window", () => {
  assert.equal(use(), "ALLOW");
  assert.equal(use({ tenantId: "t2" }), "DENY");
  assert.equal(use({ permission: "membership.read" }), "DENY");
  assert.equal(use({ operator: "op2" }), "DENY");
});
test("the window is half open: not before the start, not at or after the end", () => {
  assert.equal(use({ now: 999 }), "DENY");
  assert.equal(use({ now: 1000 }), "ALLOW");
  assert.equal(use({ now: 4599 }), "ALLOW");
  assert.equal(use({ now: 4600 }), "DENY");
});
test("durations are capped and permanent access is impossible", () => {
  for (const seconds of [0, -5, 8 * 3600 + 1, Infinity, NaN, 1.5]) assert.equal(pg.approve(req(), { approver: "sec1", now: 1, seconds }).ok, false);
  assert.equal(pg.approve(req(), { approver: "sec1", now: 1, seconds: 8 * 3600 }).ok, true);
});
test("a revoked grant stops at once and cannot be approved again", () => {
  assert.equal(pg.authorizeGrant({ grant: pg.revoke(active()), operator: "op1", tenantId: "t1", permission: "security_event.read", now: 2000 }).kind, "DENY");
  assert.equal(pg.approve(active(), { approver: "sec2", now: 1, seconds: 60 }).ok, false);
});
test("break-glass is short, needs no approver, and always owes a review", () => {
  const r = pg.request({ kind: "break_glass", requester: "op1", tenantId: "t1", permissions: ["security_event.read"], reason: REASON });
  assert.ok(r.ok); assert.equal(r.value.reviewDue, true);
  assert.equal(pg.breakGlass(r.value, { now: 1000, seconds: 3601 }).ok, false);
  const g = pg.breakGlass(r.value, { now: 1000, seconds: 3600 });
  assert.ok(g.ok);
  assert.equal(pg.authorizeGrant({ grant: g.value, operator: "op1", tenantId: "t1", permission: "security_event.read", now: 2000 }).kind, "ALLOW");
  assert.equal(pg.authorizeGrant({ grant: g.value, operator: "op1", tenantId: "t1", permission: "security_event.read", now: 4600 }).kind, "DENY");
  assert.equal(pg.breakGlass(req(), { now: 1, seconds: 60 }).ok, false);
});
