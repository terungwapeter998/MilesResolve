import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { session } from "../api/index.ts";

const h = (t: string) => createHash("sha256").update(t).digest("hex");
const open = (o: Partial<Parameters<typeof session.open>[0]> = {}) =>
  session.open({ id: "s1", principalId: "p1", assurance: "password", now: 1000, absoluteSeconds: 7200, idleSeconds: 600, refreshHash: h("t0"), ...o });

test("a session is active, then expires by idleness and by absolute time", () => {
  const s = open();
  assert.equal(session.stateOf(s, 1599), "active");
  assert.equal(session.stateOf(s, 1600), "expired");
  const kept = { ...s, lastSeenAt: 8000 };
  assert.equal(session.stateOf(kept, 8100), "active");  // activity keeps it alive past the first idle window
  assert.equal(session.stateOf(kept, 8199), "active");
  assert.equal(session.stateOf(kept, 8200), "expired"); // absolute limit (1000 + 7200) wins over activity
});
test("limits are enforced and out-of-range lifetimes refused at open", () => {
  for (const o of [{ absoluteSeconds: 0 }, { absoluteSeconds: 12 * 3600 + 1 }, { idleSeconds: 0 }, { idleSeconds: 1801 }, { refreshHash: "plain-token" }]) assert.throws(() => open(o));
});
test("refresh rotates the token and extends idleness", () => {
  const r = session.refresh(open(), { presentedHash: h("t0"), newHash: h("t1"), now: 1300 });
  assert.ok(r.ok); assert.equal(r.session.currentHash, h("t1")); assert.equal(r.session.lastSeenAt, 1300);
});
test("replaying a rotated token revokes the whole session, including the new token", () => {
  const first = session.refresh(open(), { presentedHash: h("t0"), newHash: h("t1"), now: 1100 });
  assert.ok(first.ok);
  const replay = session.refresh(first.session, { presentedHash: h("t0"), newHash: h("t2"), now: 1200 });
  assert.ok(!replay.ok); assert.equal(replay.reason, "replay"); assert.equal(replay.session.revoked, true);
  const after = session.refresh(replay.session, { presentedHash: h("t1"), newHash: h("t3"), now: 1201 });
  assert.ok(!after.ok); assert.equal(after.reason, "revoked");
});
test("an unknown token changes nothing and does not revoke", () => {
  const r = session.refresh(open(), { presentedHash: h("guess"), newHash: h("t1"), now: 1100 });
  assert.ok(!r.ok); assert.equal(r.reason, "unknown"); assert.equal(r.session.revoked, false);
});
test("an expired or revoked session cannot refresh, even with the right token", () => {
  assert.equal((session.refresh(open(), { presentedHash: h("t0"), newHash: h("t1"), now: 1700 }) as { reason: string }).reason, "expired");
  assert.equal((session.refresh(session.revoke(open()), { presentedHash: h("t0"), newHash: h("t1"), now: 1100 }) as { reason: string }).reason, "revoked");
});
test("a malformed new hash is a programming error, not a silent weak token", () => assert.throws(() => session.refresh(open(), { presentedHash: h("t0"), newHash: "x", now: 1100 })));
