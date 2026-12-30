// What the gateway itself costs: many tasks through the real database with a provider that answers at once. Prints
// measurements; asserts only that every task finished. Run by run_ai_perf.py. usage: node ai_perf.mjs <port>
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";
import { withTenant } from "../../../libs/tenant-context/src/with-tenant.ts";
import { relayOnce } from "../../../libs/events/src/relay.ts";
import { ingest, signWebhook, textFor } from "../../../modules/interaction/api/index.ts";
import { createBreaker, decide, request, requestAgain, runNext, setPolicy } from "../../../modules/ai-runtime/api/index.ts";
import { consumers } from "../../../apps/worker/consumers.ts";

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

const TASKS = Number(process.env.MR_PERF_TASKS ?? 200), WORKERS = Number(process.env.MR_PERF_WORKERS ?? 2);
const times = [];
const queued = [];
for (let i = 0; i < TASKS; i++) {
  const receipt = await receive();
  queued.push(await inTenant(A, staff, (tx) => requestAgain(tx, "reply_draft", receipt, randomUUID())));
}
const deps = () => ({ inTenant: system, content: (id) => withTenant(contentPool, token(A), (tx) => textFor(tx, id)),
  providers: new Map([["openai", provider]]), breaker: createBreaker(), log() {}, sleep: async () => {} });
await inTenant(A, boss, (tx) => setPolicy(tx, { enabled: true, providers: ["openai"], maxClassification: "personal", maxRetentionDays: 30,
  monthlyBudgetMicros: 1_000_000_000, maxRequestMicros: 100_000, automaticTriage: false }));
await sql(admin, "UPDATE app.ai_policy SET max_concurrent = 50 WHERE tenant_id = $1", [A]).catch(() => {});
const started = performance.now();
await Promise.all(Array.from({ length: WORKERS }, async () => {
  const mine = deps();
  for (;;) {
    const t = performance.now();
    if (!await runNext(mine)) break;
    times.push(performance.now() - t);
  }
}));
const seconds = (performance.now() - started) / 1000;
times.sort((a, b) => a - b);
const at = (p) => Math.round(times[Math.min(times.length - 1, Math.floor(p * times.length))] ?? 0);
const done = (await sql(admin, "SELECT count(*)::int AS n FROM app.ai_task WHERE id = ANY ($1) AND status = 'succeeded'", [queued]))[0].n;
console.log(JSON.stringify({ tasks: TASKS, workers: WORKERS, succeeded: done, seconds: Number(seconds.toFixed(1)),
  tasksPerSecond: Number((done / seconds).toFixed(1)), overheadMs: { p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) } }));
process.exit(done === TASKS ? 0 : 1);
