// Outbound actions against the REAL database: real logins, signed tokens, forced row security, triggers. Providers are
// stand-ins. Run by run_action_tests.py. usage: node action_check.mjs <port>
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";
import { withTenant } from "../../../libs/tenant-context/src/with-tenant.ts";
import { relayOnce } from "../../../libs/events/src/relay.ts";
import { ingest, signWebhook, textFor } from "../../../modules/interaction/api/index.ts";
import { createBreaker, decide, request, requestAgain, runNext, setPolicy } from "../../../modules/ai-runtime/api/index.ts";
import { setSendPolicy } from "../../../modules/policy/api/index.ts";
import { approve, reject, revoke } from "../../../modules/approval/api/index.ts";
import { cancelSend, listActions, reconcile, requestSend } from "../../../modules/execution/api/index.ts";
import { consumers } from "../../../apps/worker/consumers.ts";
import { createActionRunner } from "../../../apps/worker/actions.ts";

const port = Number(process.argv[2]);
const KEY = Buffer.from(process.env.MR_TEST_KEY, "hex");
const A = "aaaaaaaa-0000-0000-0000-000000000000", B = "bbbbbbbb-0000-0000-0000-000000000000";
const pool = (user) => new pg.Pool({ host: "127.0.0.1", port, database: "mr", user, max: 8 });
const [admin, app, ingressPool, relayPool, contentPool, platform, maintenance] =
  ["postgres", "mr_app", "mr_ingress", "mr_relay", "mr_content", "mr_platform", "mr_maintenance"].map(pool);
const sql = async (p, text, v) => (await p.query(text, v)).rows;
const token = (tenantId, principalId) =>
  mintTenantToken({ tenantId, kid: "k1", key: KEY, now: Math.floor(Date.now() / 1000), ...(principalId ? { principalId, mfa: true } : {}) });
const inTenant = (tenant, who, work) => withTenant(app, token(tenant, who), work);
const system = (work) => inTenant(A, undefined, work);
const denied = /authorization denied|step-up required|permission denied|row-level security/;

async function person(tenant, role) {
  const id = (await sql(admin, "INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id"))[0].id;
  const m = (await sql(admin, "INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ($1, $2, 'active') RETURNING id",
    [tenant, id]))[0].id;
  await sql(admin, "INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) VALUES ($1, $2, $3, $2)", [tenant, m, role]);
  return id;
}
const boss = await person(A, "tenant_admin"), second = await person(A, "tenant_admin");
const staff = await person(A, "support_agent"), leaver = await person(A, "support_agent"), plain = await person(A, "member");
const bossB = await person(B, "tenant_admin");

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.stack?.split("\n").slice(0, 4).join(" | ")}`); }
}

// ---- platform set-up -----------------------------------------------------------------------------------------------------------
const operator = (await sql(admin, "INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id"))[0].id;
await sql(admin, "INSERT INTO identity.platform_role (principal_id, role) VALUES ($1, 'operator')", [operator]);
const secret = "s".repeat(43);
const session = (await sql(admin, `INSERT INTO identity.session (principal_id, assurance, current_hash, idle_seconds, absolute_expires_at)
  VALUES ($1, 'mfa', $2, 1800, now() + interval '1 hour') RETURNING id`, [operator, createHash("sha256").update(secret).digest("hex")]))[0].id;
async function asOperator(text, v) {
  const c = await platform.connect();
  try {
    await c.query("BEGIN");
    await c.query("SELECT set_config('platform.session_id', $1, true), set_config('platform.session_secret', $2, true)", [session, secret]);
    const r = await c.query(text, v);
    await c.query("COMMIT");
    return r.rows;
  } catch (e) { await c.query("ROLLBACK"); throw e; } finally { c.release(); }
}
const MODEL = "openai:agent-test";
await asOperator(`INSERT INTO ai.model (id, provider, model_id, capabilities, max_output_tokens, timeout_ms, input_micros_per_mtok,
  output_micros_per_mtok, pricing_version, retention_days, operator, reason)
  VALUES ($1, 'openai', 'agent-test', '{text,structured_output}', 4000, 2000, 1000, 2000, 'test', 30, $2, 'registered by the test')`, [MODEL, operator]);
for (const task of ["reply_draft"]) {
  await asOperator("INSERT INTO ai.prompt (task, version, system, operator) VALUES ($1, 1, 'A test prompt for the agent runtime.', $2)", [task, operator]);
  await asOperator(`INSERT INTO ai.evaluation (model, task, prompt_version, dataset_version, code_version, samples, metrics, passed, operator)
    VALUES ($1, $2, 1, 'test', 'test', 1, '{}', true, $3)`, [MODEL, task, operator]);
}
for (const state of ["APPROVED", "ACTIVE"]) await asOperator("UPDATE ai.model SET state = $2, operator = $3 WHERE id = $1", [MODEL, state, operator]);
await asOperator("UPDATE ai.provider SET state = 'ACTIVE', reason = 'set by the test run', operator = $1 WHERE id = 'openai'", [operator]);
for (const task of ["reply_draft"]) {
  await asOperator("INSERT INTO ai.route (task, version, prompt_version, models, operator, reason) VALUES ($1, 1, 1, $2, $3, 'test routing')",
    [task, [MODEL], operator]);
}
await inTenant(A, boss, (tx) => setPolicy(tx, { enabled: true, providers: ["openai"], maxClassification: "personal", maxRetentionDays: 30,
  monthlyBudgetMicros: 10_000_000, maxRequestMicros: 100_000, automaticTriage: false }));
const connection = (await sql(admin, `INSERT INTO app.inbound_connection (tenant_id, channel, label, secret_ref, max_per_minute, retention_days)
  VALUES ($1, 'webhook', 'agent', 'conn-agent', 600, 30) RETURNING id`, [A]))[0].id;
const whsec = "w".repeat(48);
async function receive(text = "Can I return this within thirty days?") {
  const body = Buffer.from(JSON.stringify({ text, sender: { email: "ada@example.test" } }));
  const headers = signWebhook({ secret: whsec, messageId: `m-${randomUUID()}`, timestamp: Math.floor(Date.now() / 1000), body });
  const r = await ingest({ ingressPool, mintToken: token, secrets: async () => [whsec] },
    { connectionId: connection, headers, body, contentType: "application/json" });
  assert.equal(r.kind, "accepted");
  await relayOnce({ relayPool, appPool: app, mintToken: (t) => token(t), consumers, log() {} });
  return r.receiptId;
}


await inTenant(A, boss, (tx) => setPolicy(tx, { enabled: true, providers: ["openai"], maxClassification: "personal", maxRetentionDays: 30,
  monthlyBudgetMicros: 10_000_000, maxRequestMicros: 100_000, automaticTriage: false }));
const provider = { name: "openai", capabilities: new Set(["structured_output"]), async generate(r) {
  return { finish: "complete", text: JSON.stringify({ reply: "Thank you. A colleague will confirm this.", needsHuman: false, note: "" }),
    toolCalls: [], usage: { inputTokens: 10, outputTokens: 10 }, model: r.model, requestId: "req" };
} };
/** An approved draft for a fresh message. */
async function draft() {
  const receipt = await receive();
  const task = await inTenant(A, staff, (tx) => requestAgain(tx, "reply_draft", receipt, randomUUID()));
  await runNext({ inTenant: system, content: (id) => withTenant(contentPool, token(A), (tx) => textFor(tx, id)),
    providers: new Map([["openai", provider]]), breaker: createBreaker(), log() {}, sleep: async () => {} });
  const p = (await sql(admin, "SELECT id, risk FROM app.ai_proposal WHERE task_id = $1", [task]))[0];
  await inTenant(A, boss, (tx) => decide(tx, p.id, true, "checked for the send test"));
  return p.id;
}
const sent = [];
let answer = { status: 202 };
const worker = createActionRunner({ appPool: app, maintenance, mintToken: (t) => token(t), secrets: async () => ["k".repeat(48)],
  log() {}, send: async (d) => { sent.push(d); return answer; } });
const enable = (state) => asOperator("UPDATE ai.action_type SET state = $1, reason = 'set by the action tests', operator = $2", [state, operator]);
const rules = (over = {}) => inTenant(A, boss, (tx) => setSendPolicy(tx,
  { enabled: true, allowHighRisk: true, maxPerDay: 100, reason: "rules for the action tests", ...over }));
const endpoint = (url) => asOperator(`INSERT INTO app.delivery_endpoint (tenant_id, connection_id, url, secret_ref, state, reason, operator)
  VALUES ($1, $2, $3, 'a/one', 'ACTIVE', 'set by the action tests', $4)
  ON CONFLICT (tenant_id, connection_id) DO UPDATE SET url = $3, operator = $4`, [A, connection, url, operator]);
const ask = (p, who = staff) => inTenant(A, who, (tx) => requestSend(tx, p, "the customer is waiting for this"));
const actionOf = async (id) => (await sql(admin, "SELECT * FROM app.action WHERE id = $1", [id]))[0];
const ok = (id, who = second) => inTenant(A, who, async (tx) => approve(tx, id, (await actionOf(id)).content_sha256, "read it and it is right"));

await check("everything is off until turned on, and each missing switch is named", async () => {
  const a = await ask(await draft());
  assert.equal(a.state, "denied");
  assert.deepEqual(a.refusals.sort(), ["action_disabled", "no_destination", "workspace_policy_off"]);
});
await enable("ACTIVE"); await rules(); await endpoint("https://help.example.com/replies");

await check("asked, approved by someone else, sent once, signed", async () => {
  const a = await ask(await draft());
  assert.equal(a.state, "awaiting_approval");
  await ok(a.id);
  await worker(); await worker();
  assert.equal(sent.filter((d) => d.headers["x-mr-message-id"] === a.id).length, 1);
  assert.equal((await actionOf(a.id)).state, "succeeded");
});
await check("the person who asked cannot approve", async () => {
  const a = await ask(await draft(), boss);
  await assert.rejects(ok(a.id, boss), /cannot approve/);
});
await check("an agent-level role cannot approve, and the system cannot ask or approve", async () => {
  const p = await draft();
  await assert.rejects(system((tx) => requestSend(tx, p, "asked by the system")), denied);
  const a = await ask(p);
  await assert.rejects(ok(a.id, staff), denied);
  await assert.rejects(system((tx) => approve(tx, a.id, "0".repeat(64), "approved by nobody")), denied);
});
await check("approval is of the exact text", async () => {
  const a = await ask(await draft());
  await assert.rejects(inTenant(A, second, (tx) => approve(tx, a.id, "0".repeat(64), "approving other text")), /not the text/);
});
await check("state cannot be set directly", async () => {
  const a = await ask(await draft());
  await assert.rejects(inTenant(A, boss, (tx) => tx.query("UPDATE app.action SET state = 'approved' WHERE id = $1", [a.id])), /only an approval/);
  await assert.rejects(system((tx) => tx.query("UPDATE app.action SET state = 'executing' WHERE id = $1", [a.id])), /cannot become/);
});
await check("one live send per draft", async () => {
  const p = await draft();
  await ask(p);
  await assert.rejects(ask(p), /action_one_live|duplicate/);
});
await check("rejected, revoked and cancelled sends never go", async () => {
  const before = sent.length;
  const a = await ask(await draft()), b = await ask(await draft()), c = await ask(await draft());
  await inTenant(A, second, (tx) => reject(tx, a.id, "this should not go out"));
  await ok(b.id);
  await inTenant(A, second, (tx) => revoke(tx, b.id, "changed my mind about it"));
  await inTenant(A, staff, (tx) => cancelSend(tx, c.id));
  await worker();
  assert.equal(sent.length, before);
});
await check("a destination changed after approval stops the send", async () => {
  const a = await ask(await draft());
  await ok(a.id);
  await endpoint("https://elsewhere.example.com/replies");
  await worker();
  const now = await actionOf(a.id);
  assert.equal(now.state, "denied");
  assert.ok(now.refusals.includes("destination_changed"));
  await endpoint("https://help.example.com/replies");
});
await check("new rules, or the platform switch, stop an approved send", async () => {
  const a = await ask(await draft());
  await ok(a.id);
  await rules({ maxPerDay: 99 });
  await worker();
  assert.ok((await actionOf(a.id)).refusals.includes("policy_changed"));
  const b = await ask(await draft());
  await ok(b.id);
  await enable("DISABLED");
  await worker();
  assert.ok((await actionOf(b.id)).refusals.includes("action_disabled"));
  await enable("ACTIVE");
});
await check("the daily limit holds", async () => {
  await rules({ maxPerDay: 0 });
  assert.ok((await ask(await draft())).refusals.includes("daily_limit"));
  await rules();
});
await check("an unclear answer is unknown, is not repeated, and a person settles it", async () => {
  const a = await ask(await draft());
  await ok(a.id);
  answer = { status: 503 };
  await worker();
  answer = { status: 202 };
  await worker();
  assert.equal((await actionOf(a.id)).state, "unknown");
  assert.equal(sent.filter((d) => d.headers["x-mr-message-id"] === a.id).length, 1);
  await assert.rejects(inTenant(A, staff, (tx) => reconcile(tx, a.id, true, "guessing that it arrived")), denied);
  await inTenant(A, second, (tx) => reconcile(tx, a.id, false, "the help desk has no record of it"));
  assert.equal((await actionOf(a.id)).state, "failed");
});
await check("another workspace sees nothing and can decide nothing", async () => {
  const a = await ask(await draft());
  assert.equal((await inTenant(B, bossB, listActions)).length, 0);
  await assert.rejects(inTenant(B, bossB, (tx) => approve(tx, a.id, "0".repeat(64), "from another workspace")), /no such send/);
});
await check("decisions and sends are kept", async () => {
  await assert.rejects(sql(admin, "DELETE FROM app.action"), /never removed/);
  await assert.rejects(sql(admin, "UPDATE app.policy_decision SET effect = 'PROCEED'"), /never|cannot|not/);
  await assert.rejects(sql(admin, "DELETE FROM app.approval"), /never edited/);
});

process.exit(failed ? 1 : 0);
