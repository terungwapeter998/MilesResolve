import { test } from "node:test";
import assert from "node:assert/strict";
import { withTenant, type Client, type Pool } from "../src/with-tenant.ts";

// A recording client. It stands in for a driver only to pin the statement sequence and release
// behaviour; the database-side behaviour is tested against real PostgreSQL in
// security/tests/rls/run_signed_context_tests.py.
function fakePool(failOn: RegExp | null = null, failRollback = false) {
  const log: string[] = [];
  const params: unknown[][] = [];
  const released: unknown[] = [];
  let connects = 0;
  const client: Client = {
    async query(text: string, p?: unknown[]) {
      log.push(text);
      params.push(p ?? []);
      if (failRollback && /^ROLLBACK/.test(text)) throw new Error("rollback failed");
      if (failOn && failOn.test(text)) throw new Error("boom");
      return { rows: [] };
    },
    release(err?: unknown) { released.push(err ?? null); },
  };
  const pool: Pool = { async connect() { connects++; return client; } };
  return { pool, log, params, released, connects: () => connects };
}

const PLACEHOLDER_VALUE = "payload.signature";

test("runs BEGIN, set_config(token, local=true) bound as a parameter, the work, then COMMIT", async () => {
  const f = fakePool();
  const out = await withTenant(f.pool, PLACEHOLDER_VALUE, async (tx) => { await tx.query("SELECT 1"); return 42; });
  assert.equal(out, 42);
  assert.deepEqual(f.log, ["BEGIN", "SELECT set_config('app.tenant_token', $1, true)", "SELECT 1", "COMMIT"]);
  assert.deepEqual(f.params[1], [PLACEHOLDER_VALUE]);
  assert.ok(!f.log.join(" ").includes(PLACEHOLDER_VALUE), "token must never be interpolated into SQL text");
  assert.deepEqual(f.released, [null]);
});

test("a failure in the work rolls back, rethrows and releases", async () => {
  const f = fakePool();
  await assert.rejects(withTenant(f.pool, PLACEHOLDER_VALUE, async () => { throw new Error("work failed"); }), /work failed/);
  assert.deepEqual(f.log.slice(-1), ["ROLLBACK"]);
  assert.ok(!f.log.includes("COMMIT"));
  assert.deepEqual(f.released, [null]);
});

test("if setting the token fails the work never runs", async () => {
  const f = fakePool(/set_config/);
  let ran = false;
  await assert.rejects(withTenant(f.pool, PLACEHOLDER_VALUE, async () => { ran = true; }), /boom/);
  assert.equal(ran, false);
  assert.deepEqual(f.log.slice(-1), ["ROLLBACK"]);
});

test("a failed COMMIT is rolled back and rethrown, never reported as success", async () => {
  const f = fakePool(/^COMMIT/);
  await assert.rejects(withTenant(f.pool, PLACEHOLDER_VALUE, async () => "x"), /boom/);
  assert.deepEqual(f.log.slice(-2), ["COMMIT", "ROLLBACK"]);
});

test("if ROLLBACK itself fails the connection is destroyed, not returned to the pool", async () => {
  const f = fakePool(null, true);
  await assert.rejects(withTenant(f.pool, PLACEHOLDER_VALUE, async () => { throw new Error("work failed"); }), /work failed/);
  assert.equal(f.released.length, 1);
  assert.ok(f.released[0] instanceof Error);
});

test("an empty or non-string token is refused before any connection is taken", async () => {
  for (const bad of ["", "   ", undefined as unknown as string, null as unknown as string]) {
    const f = fakePool();
    await assert.rejects(withTenant(f.pool, bad, async () => 1), /token/i);
    assert.equal(f.connects(), 0);
  }
});

test("work cannot open, commit or roll back its own transaction", async () => {
  for (const stmt of ["BEGIN", "begin;", "START TRANSACTION", "COMMIT", "END", "ROLLBACK"]) {
    const f = fakePool();
    await assert.rejects(withTenant(f.pool, PLACEHOLDER_VALUE, (tx) => tx.query(stmt)), /transaction control/i, stmt);
    assert.deepEqual(f.log, ["BEGIN", "SELECT set_config('app.tenant_token', $1, true)", "ROLLBACK"], stmt);
  }
});

test("work cannot set or change the tenant settings, at any scope", async () => {
  const attempts = [
    "SET app.tenant_token = 'x'",
    "SET LOCAL app.tenant_id = 'bbbbbbbb-0000-0000-0000-000000000000'",
    "set session app.tenant_token to 'x'",
    "SELECT set_config('app.tenant_token', 'x', false)",
    "SELECT SET_CONFIG ( 'app.tenant_id' , 'x' , true )",
    "RESET app.tenant_token",
    "ALTER ROLE mr_app SET app.tenant_token = 'x'",
  ];
  for (const stmt of attempts) {
    const f = fakePool();
    await assert.rejects(withTenant(f.pool, PLACEHOLDER_VALUE, (tx) => tx.query(stmt)), /app\.\* setting/i, stmt);
    assert.ok(!f.log.includes(stmt), `${stmt} must not reach the database`);
  }
});

test("the transaction handle is dead once the work has finished", async () => {
  const f = fakePool();
  let leaked: Client["query"] | undefined;
  await withTenant(f.pool, PLACEHOLDER_VALUE, async (tx) => { leaked = tx.query.bind(tx); });
  await assert.rejects(leaked!("SELECT 1"), /finished/i);
  assert.ok(!f.log.includes("SELECT 1"));
});

test("ordinary work statements and savepoints are allowed", async () => {
  const f = fakePool();
  await withTenant(f.pool, PLACEHOLDER_VALUE, async (tx) => {
    await tx.query("SAVEPOINT s");
    await tx.query("SELECT email FROM app.customer WHERE id = $1", ["x"]);
    await tx.query("ROLLBACK TO SAVEPOINT s");
  });
  assert.ok(f.log.includes("SAVEPOINT s") && f.log.includes("ROLLBACK TO SAVEPOINT s"));
});
