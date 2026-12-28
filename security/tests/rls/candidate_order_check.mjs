// Candidate retrieval is bounded, so what it keeps must not depend on the query plan: the same data gives the same candidates.
// Run by run_console_tests.py. usage: node candidate_order_check.mjs <port>
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";
import { withTenant } from "../../../libs/tenant-context/src/with-tenant.ts";
import { resolve } from "../../../modules/customer/api/index.ts";

const port = Number(process.argv[2]);
const KEY = Buffer.from(process.env.MR_TEST_KEY, "hex");
const A = "aaaaaaaa-0000-0000-0000-000000000000";
const [admin, app] = ["postgres", "mr_app"].map((user) => new pg.Pool({ host: "127.0.0.1", port, database: "mr", user, max: 4 }));
const token = (principalId) =>
  mintTenantToken({ tenantId: A, kid: "k1", key: KEY, now: Math.floor(Date.now() / 1000), ...(principalId ? { principalId, mfa: true } : {}) });
const sql = async (text, v) => (await admin.query(text, v)).rows;

// Take the planner's sorted plan away from the application role: an order that was only an accident of that plan is gone.
await sql("ALTER ROLE mr_app IN DATABASE mr SET enable_sort = off"); // before the role's first connection

const boss = (await sql("INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id"))[0].id;
const member = (await sql("INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ($1, $2, 'active') RETURNING id", [A, boss]))[0].id;
await sql("INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) VALUES ($1, $2, 'tenant_admin', $2)", [A, member]);
for (const [account, authoritative] of [["order-crm", true], ["order-chat", false]]) {
  await withTenant(app, token(boss), (tx) => tx.query(`INSERT INTO app.identity_source (tenant_id, system, account, label, authoritative)
    VALUES (app.current_tenant(), 'provider', $1, $1, $2)`, [account, authoritative]));
}
const say = (account, assertion) => withTenant(app, token(), (tx) =>
  resolve(tx, { system: "provider", account, recordId: `r-${randomUUID()}`, observedAt: new Date(), assertion }));

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.stack?.split("\n").slice(0, 4).join(" | ")}`); }
}

const email = "shared@order.test";
const ids = [];
for (let n = 0; n < 25; n++) ids.push((await say("order-crm", { externalId: `o-${n}`, email })).customerId);

await check("more owners of an address than are kept: the candidates are the lowest twenty ids, every time", async () => {
  const guess = await say("order-chat", { email });
  assert.deepEqual([guess.outcome, guess.candidates], ["POSSIBLE_MATCH", [...ids].sort().slice(0, 20)]);
});

await check("a new record sharing that address is compared with the lowest ten ids", async () => {
  const fresh = (await say("order-crm", { externalId: "o-fresh", email })).customerId;
  const pairs = await sql("SELECT customer_a AS a, customer_b AS b FROM app.duplicate_candidate WHERE $1 IN (customer_a, customer_b)", [fresh]);
  assert.deepEqual(pairs.map((p) => (p.a === fresh ? p.b : p.a)).sort(), [...ids].sort().slice(0, 10));
});

await Promise.all([admin.end(), app.end()]);
process.exitCode = failed ? 1 : 0;
