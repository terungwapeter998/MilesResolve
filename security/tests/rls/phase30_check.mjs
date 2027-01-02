// Phase 30 behaviour checks. Run by run_phase30_tests.py. usage: node phase30_check.mjs <port>
// Fixtures are written by a superuser with triggers off; every behaviour under test then runs with triggers on, as the role
// that runs it in production.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";
import { withTenant } from "../../../libs/tenant-context/src/with-tenant.ts";
import { resolve } from "../../../modules/customer/api/index.ts";
import { purgeChatReplies } from "../../../modules/continuity/infrastructure/chat.ts";
import { deliver } from "../../../modules/developer/infrastructure/dispatch.ts";

const port = Number(process.argv[2]);
const KEY = Buffer.from(process.env.MR_TEST_KEY, "hex");
const [admin, app, maintenance] = ["postgres", "mr_app", "mr_maintenance"]
  .map((user) => new pg.Pool({ host: "127.0.0.1", port, database: "mr", user, max: 4 }));
const sql = async (text, v) => (await admin.query(text, v)).rows;
const seed = async (text, v) => {
  const c = await admin.connect();
  try {
    await c.query("BEGIN");
    await c.query("SET LOCAL session_replication_role = replica");
    const { rows } = await c.query(text, v);
    await c.query("COMMIT");
    return rows;
  } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
};
const token = (tenantId, principalId) => mintTenantToken({ tenantId, kid: "k1", key: KEY, now: Math.floor(Date.now() / 1000),
  ...(principalId ? { principalId, mfa: true } : {}) });

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`PASS ${name}`); }
  catch (e) { failed++; console.log(`FAIL ${name}: ${e.stack?.split("\n").slice(0, 12).join(" | ")}`); }
}

// ---- twenty workspaces, each with an administrator and a customer -----------------------------------------------------------
async function workspace(n) {
  const id = randomUUID();
  await sql(`INSERT INTO platform.tenant (id, idempotency_key, display_name, jurisdiction, data_region)
    VALUES ($1, $2, $3, 'NG', 'ng-lagos-1')`, [id, `p30-${id}`, `p30-${n}`]);
  await sql("SELECT platform.transition_tenant($1, 'active', 'seed', 1)", [id]);
  const admin_ = (await sql("INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id"))[0].id;
  const m = (await sql("INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ($1, $2, 'active') RETURNING id", [id, admin_]))[0].id;
  await sql("INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) VALUES ($1, $2, 'tenant_admin', $2)", [id, m]);
  const as = (work) => withTenant(app, token(id, admin_), work);
  await as((tx) => tx.query(`INSERT INTO app.identity_source (tenant_id, system, account, label, authoritative)
    VALUES (app.current_tenant(), 'provider', 'crm', 'crm', true)`));
  await withTenant(app, token(id), (tx) => resolve(tx, { system: "provider", account: "crm", recordId: `r-${n}`,
    observedAt: new Date(), assertion: { externalId: `x-${n}`, email: `person${n}@p30.test` } }));
  return { id, admin: admin_, as };
}
const spaces = [];
for (let n = 0; n < 20; n++) spaces.push(await workspace(n));

await check("no workspace reads a row of another from any table it may select (20 workspaces)", async () => {
  const tables = (await sql(`SELECT DISTINCT c.oid::regclass::text AS t FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
    WHERE n.nspname = 'app' AND c.relkind IN ('r', 'p') AND has_column_privilege('mr_app', c.oid, a.attnum, 'SELECT')
    ORDER BY 1`)).map((r) => r.t);
  assert.ok(tables.length > 80, `only ${tables.length} tables`);
  const leaks = [];
  let rows = 0;
  for (const space of spaces) {
    await space.as(async (tx) => {
      for (const t of tables) {
        const [r] = (await tx.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE tenant_id <> app.current_tenant())::int AS other FROM ${t}`)).rows;
        rows += r.n;
        if (r.other > 0) leaks.push(`${t}: ${r.other}`);
      }
    });
  }
  assert.deepEqual(leaks, []);
  assert.ok(rows > 100, `the sweep saw only ${rows} rows: it proves nothing`);
});

await check("a token for one workspace cannot write into another", async () => {
  await assert.rejects(spaces[0].as((tx) => tx.query(`INSERT INTO app.identity_source (tenant_id, system, account, label, authoritative)
    VALUES ($1, 'provider', 'planted', 'planted', true)`, [spaces[1].id])), /row-level security/);
});

// ---- legal holds against the purges -----------------------------------------------------------------------------------------
const operator = (await sql("INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id"))[0].id;
const hold = (tenant) => seed(`INSERT INTO app.governance_hold (tenant_id, scope, matter, authority, reason, review_due, placed_by)
  VALUES ($1, 'workspace', 'M-1', 'court order', 'kept while the matter is still open', current_date + 30, $2)`, [tenant, operator]);
const release = (tenant) => seed(`UPDATE app.governance_hold SET released_at = now(), released_by = $2,
  release_reason = 'the matter has been closed' WHERE tenant_id = $1`, [tenant, operator]);

async function oldChatReply(tenant) {
  const session = randomUUID();
  await seed(`INSERT INTO app.chat_session (tenant_id, id, conversation_id, connection_id, invite_sha256, state, reason, created_by, invite_expires_at)
    VALUES ($1, $2, $3, $3, $4, 'ended', 'a fixture for the test', $5, now())`, [tenant, session, randomUUID(), "0".repeat(64), operator]);
  await seed(`INSERT INTO app.chat_reply (tenant_id, session_id, author, body, sent_at)
    VALUES ($1, $2, $3, 'words to keep', now() - interval '31 days')`, [tenant, session, operator]);
}
const replyKept = async (tenant) => (await sql("SELECT body FROM app.chat_reply WHERE tenant_id = $1", [tenant]))[0].body !== null;

await check("a workspace hold keeps chat replies that are due for removal, and release removes them", async () => {
  const [held, free] = [spaces[2].id, spaces[3].id];
  await oldChatReply(held);
  await oldChatReply(free);
  await hold(held);
  await purgeChatReplies(maintenance);
  assert.deepEqual([await replyKept(held), await replyKept(free)], [true, false]);
  await release(held);
  await purgeChatReplies(maintenance);
  assert.equal(await replyKept(held), false);
});

await check("a workspace hold keeps cached model answers past their period, and does not stop others being removed", async () => {
  const [held, free] = [spaces[4].id, spaces[5].id];
  for (const t of [held, free]) {
    await seed(`INSERT INTO app.ai_response_cache (tenant_id, task, model, prompt_version, input_sha256, receipt_id, answer, created_at)
      VALUES ($1, 'triage', 'm', 1, $2, $3, '{}', now() - interval '40 days')`, [t, "1".repeat(64), randomUUID()]);
  }
  await seed(`INSERT INTO retention.setting (class, days, operator, reason) VALUES ('ai_content', 30, $1, 'a period set by the test')
    ON CONFLICT (class) DO UPDATE SET days = 30`, [operator]);
  await hold(held);
  await maintenance.query("SELECT retention.purge_derived(100)");
  const left = await sql("SELECT tenant_id FROM app.ai_response_cache WHERE tenant_id = ANY ($1)", [[held, free]]);
  assert.deepEqual(left.map((r) => r.tenant_id), [held]);
  await release(held);
  await maintenance.query("SELECT retention.purge_derived(100)");
  assert.equal((await sql("SELECT 1 FROM app.ai_response_cache WHERE tenant_id = $1", [held])).length, 0);
});

// ---- webhooks ----------------------------------------------------------------------------------------------------------------
await seed(`INSERT INTO platform.region (id, location, state, requested_by) VALUES ('ng-lagos-1', 'Lagos', 'active', $1)
  ON CONFLICT (id) DO UPDATE SET state = 'active'`, [operator]);
await seed(`INSERT INTO platform.deployment_region (region, operator) SELECT 'ng-lagos-1', $1
  WHERE NOT EXISTS (SELECT 1 FROM platform.deployment_region)`, [operator]);
async function queued(tenant) {
  const endpoint = randomUUID();
  await seed(`INSERT INTO app.webhook_endpoint (tenant_id, id, url, events, created_by)
    VALUES ($1, $2, 'https://receiver.example/hook', '{message.received}', $3)`, [tenant, endpoint, operator]);
  await seed(`INSERT INTO app.webhook_delivery (tenant_id, endpoint_id, event_id, type, body)
    VALUES ($1, $2, $3, 'message.received', '{"type":"message.received"}')`, [tenant, endpoint, randomUUID()]);
}
const stateOf = async (tenant) => (await sql("SELECT state FROM app.webhook_delivery WHERE tenant_id = $1", [tenant]))[0].state;

await check("the worker delivers a queued webhook, and none for a suspended workspace or the sandbox of one", async () => {
  const [live, stopped, parent, sandbox] = [spaces[6].id, spaces[7].id, spaces[8].id, spaces[9].id];
  for (const t of [live, stopped, sandbox]) await queued(t);
  await seed("UPDATE platform.tenant SET state = 'suspended' WHERE id = ANY ($1)", [[stopped, parent]]);
  await seed(`INSERT INTO platform.sandbox (tenant_id, parent_id, created_by, expires_at) VALUES ($1, $2, $3, now() + interval '1 day')`,
    [sandbox, parent, operator]);
  const sent = [];
  await deliver(maintenance, "k".repeat(64), () => {}, async (request) => { sent.push(request.url); return { status: 200 }; });
  assert.equal(sent.length, 1, "exactly the live workspace's delivery");
  assert.deepEqual([await stateOf(live), await stateOf(stopped), await stateOf(sandbox)], ["delivered", "pending", "pending"]);
  await assert.rejects(spaces[9].as((tx) => tx.query("SELECT app.current_tenant()")), /not-active/);
});

// ---- billing ------------------------------------------------------------------------------------------------------------------
for (const [key, amount] of [["basic", 1000], ["pro", 5000]]) {
  await seed(`INSERT INTO commercial.plan (key, version, name, currency, billing, amount_minor, state, created_by, approved_by)
    VALUES ($1, 1, $1, 'NGN', 'month', $2, 'published', $3, $4)`, [key, amount, operator, randomUUID()]);
}
async function customer_(tenant) {
  const account = randomUUID();
  await seed(`INSERT INTO commercial.account (id, legal_name, billing_email, country, created_by)
    VALUES ($1, 'Acme', 'billing@acme.test', 'NG', $2)`, [account, operator]);
  await seed("INSERT INTO commercial.account_tenant (tenant_id, account_id, created_by) VALUES ($1, $2, $3)", [tenant, account, operator]);
  return account;
}
const subscription = async (tenant, account, state, reason = "fixture") => (await seed(
  `INSERT INTO commercial.subscription (tenant_id, account_id, plan_key, plan_version, state, anchor, period_start, period_end, reason,
     period_plan_key, period_plan_version)
   VALUES ($1, $2, 'basic', 1, $3, now(), now(), now() + interval '30 days', $4, 'basic', 1) RETURNING id`, [tenant, account, state, reason]))[0].id;
const seats = async (tenant) => (await sql("SELECT limit_value, mode, reason FROM commercial.effective($1, 'seats')", [tenant]))[0];

await check("subscribing again without paying does not give an ended workspace unlimited use", async () => {
  const [ended, fresh, withdrew] = [spaces[10].id, spaces[11].id, spaces[12].id];
  for (const t of [ended, fresh, withdrew]) {
    const account = await customer_(t);
    if (t === ended) await subscription(t, account, "expired", "unpaid at period end");
    if (t === withdrew) await subscription(t, account, "cancelled", "withdrawn before payment");
    await subscription(t, account, "pending_payment");
  }
  assert.deepEqual(await seats(ended), { limit_value: "0", mode: "hard", reason: "subscription_ended" });
  assert.equal((await seats(fresh)).mode, "none");
  assert.equal((await seats(withdrew)).mode, "none");
});

await check("a plan changed part way keeps the opening plan for the period's charges, and takes the new one with the next period", async () => {
  const t = spaces[13].id, id = await subscription(t, await customer_(t), "active");
  const plans = async () => (await sql("SELECT plan_key, period_plan_key FROM commercial.subscription WHERE id = $1", [id]))[0];
  await maintenance.query("UPDATE commercial.subscription SET plan_key = 'pro', reason = 'upgraded by the workspace' WHERE id = $1", [id]);
  assert.deepEqual(await plans(), { plan_key: "pro", period_plan_key: "basic" });
  await maintenance.query(`UPDATE commercial.subscription SET period_start = period_end, period_end = period_end + interval '30 days',
    reason = 'new period' WHERE id = $1`, [id]);
  assert.deepEqual(await plans(), { plan_key: "pro", period_plan_key: "pro" });
});

await check("a subscription withdrawn before payment has its open invoice voided by the worker", async () => {
  const t = spaces[14].id, account = await customer_(t), id = await subscription(t, account, "pending_payment");
  const invoice = (await seed(`INSERT INTO commercial.invoice (tenant_id, account_id, subscription_id, reason, period_start, period_end,
      currency, total_minor, state, number, due_on) VALUES ($1, $2, $3, 'first', now(), now() + interval '30 days', 'NGN', 1000, 'open',
      'P30-1', current_date + 14) RETURNING id`, [t, account, id]))[0].id;
  await assert.rejects(maintenance.query("UPDATE commercial.invoice SET state = 'void' WHERE id = $1", [invoice]), /authenticat|operator|denied/i,
    "an invoice of a live subscription is not voided without a person");
  await maintenance.query("UPDATE commercial.subscription SET state = 'cancelled', reason = 'withdrawn before payment' WHERE id = $1", [id]);
  await maintenance.query("UPDATE commercial.invoice SET state = 'void' WHERE id = $1", [invoice]);
  assert.equal((await sql("SELECT state FROM commercial.invoice WHERE id = $1", [invoice]))[0].state, "void");
});

await Promise.all([admin, app, maintenance].map((p) => p.end()));
process.exit(failed ? 1 : 0);
