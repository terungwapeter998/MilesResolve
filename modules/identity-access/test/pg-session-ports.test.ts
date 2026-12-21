import { test } from "node:test";
import assert from "node:assert/strict";
import { createPgSignInPorts, SIGN_IN_SQL, type Queryable } from "../api/index.ts";

type Call = { text: string; values: unknown[] | undefined };
function db(answer: (c: Call) => Record<string, unknown>[] | Error): { q: Queryable; calls: Call[] } {
  const calls: Call[] = [];
  return { calls, q: { query: async (text, values) => { const c = { text, values }; calls.push(c); const a = answer(c); if (a instanceof Error) throw a; return { rows: a }; } } };
}
const SID = "11111111-1111-4111-8111-111111111111";

test("every statement is a constant that uses placeholders only; values travel separately", async () => {
  for (const [name, sql] of Object.entries(SIGN_IN_SQL)) {
    assert.match(sql, /\$1/, name);
  }
  const { q, calls } = db(() => []);
  const ports = createPgSignInPorts(q);
  await ports.findLink("keycloak", "x' OR '1'='1");
  assert.equal(calls[0]?.text, SIGN_IN_SQL.findLink);
  assert.deepEqual(calls[0]?.values, ["keycloak", "x' OR '1'='1"]);
  assert.ok(!calls[0]?.text.includes("OR '1'"));
});
test("a linked identity is returned with its states; none gives undefined; duplicates are refused", async () => {
  const row = { principal_id: SID, link_state: "active", principal_state: "active" };
  assert.deepEqual(await createPgSignInPorts(db(() => [row]).q).findLink("k", "s"), { principalId: SID, linkState: "active", principalState: "active" });
  assert.equal(await createPgSignInPorts(db(() => []).q).findLink("k", "s"), undefined);
  await assert.rejects(createPgSignInPorts(db(() => [row, row]).q).findLink("k", "s"));
  await assert.rejects(createPgSignInPorts(db(() => [{ principal_id: SID, link_state: null, principal_state: "active" }]).q).findLink("k", "s"));
});
test("opening a session passes only digests and numbers, and needs exactly one row back", async () => {
  const { q, calls } = db(() => [{ id: SID }]);
  assert.equal(await createPgSignInPorts(q).openSession({ principalId: SID, assurance: "mfa", refreshHash: "a".repeat(64), absoluteSeconds: 100, idleSeconds: 50 }), SID);
  assert.deepEqual(calls[0]?.values, [SID, "mfa", 100, 50, "a".repeat(64)]);
  await assert.rejects(createPgSignInPorts(db(() => []).q).openSession({ principalId: SID, assurance: "mfa", refreshHash: "a".repeat(64), absoluteSeconds: 1, idleSeconds: 1 }));
});
test("rotation accepts only the five known statuses; anything else is an error, never a success", async () => {
  for (const s of ["ok", "replay", "expired", "revoked", "unknown"]) assert.equal(await createPgSignInPorts(db(() => [{ status: s }]).q).rotate(SID, "a", "b"), s);
  for (const bad of [[], [{ status: "OK" }], [{ status: "allowed" }], [{}], [{ status: "ok" }, { status: "ok" }], [{ status: null }]]) {
    await assert.rejects(createPgSignInPorts(db(() => bad as Record<string, unknown>[]).q).rotate(SID, "a", "b"));
  }
});
test("revoke is true only when exactly one session was ended; database errors propagate", async () => {
  assert.equal(await createPgSignInPorts(db(() => [{ id: SID }]).q).revoke(SID, "h"), true);
  assert.equal(await createPgSignInPorts(db(() => []).q).revoke(SID, "h"), false);
  await assert.rejects(createPgSignInPorts(db(() => new Error("down")).q).revoke(SID, "h"));
});
