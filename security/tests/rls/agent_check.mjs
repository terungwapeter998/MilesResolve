// The agent runtime against the REAL database: real logins, signed tokens, forced row security, triggers. Providers are
// stand-ins. Run by run_agent_tests.py. usage: node agent_check.mjs <port>
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";
import { withTenant } from "../../../libs/tenant-context/src/with-tenant.ts";
import { relayOnce } from "../../../libs/events/src/relay.ts";
import { ingest, signWebhook, textFor } from "../../../modules/interaction/api/index.ts";
import { createBreaker, decide, request, requestAgain, runNext, setPolicy } from "../../../modules/ai-runtime/api/index.ts";
import { agentPolicy, cancelRun, claimHandoff, listHandoffs, listRuns, resolveHandoff, setAgentPolicy }
  from "../../../modules/agent-runtime/api/index.ts";
import { createDocument, publishVersion, registerSource, submitVersion, withdrawVersion } from "../../../modules/knowledge/api/index.ts";
import { registerSource as registerIdentitySource } from "../../../modules/customer/api/index.ts";
import { consumers } from "../../../apps/worker/consumers.ts";
import { runAgent } from "../../../apps/worker/agent.ts";

const port = Number(process.argv[2]);
const KEY = Buffer.from(process.env.MR_TEST_KEY, "hex");
const A = "aaaaaaaa-0000-0000-0000-000000000000", B = "bbbbbbbb-0000-0000-0000-000000000000";
const pool = (user) => new pg.Pool({ host: "127.0.0.1", port, database: "mr", user, max: 8 });
const [admin, app, ingressPool, relayPool, contentPool, platform] =
  ["postgres", "mr_app", "mr_ingress", "mr_relay", "mr_content", "mr_platform"].map(pool);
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
  try { await fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.stack?.split("\n").slice(0, 24).join(" | ")}`); }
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
for (const task of ["agent_plan", "agent_compose"]) {
  await asOperator("INSERT INTO ai.prompt (task, version, system, operator) VALUES ($1, 1, 'A test prompt for the agent runtime.', $2)", [task, operator]);
  await asOperator(`INSERT INTO ai.evaluation (model, task, prompt_version, dataset_version, code_version, samples, metrics, passed, operator)
    VALUES ($1, $2, 1, 'test', 'test', 1, '{}', true, $3)`, [MODEL, task, operator]);
}
for (const state of ["APPROVED", "ACTIVE"]) await asOperator("UPDATE ai.model SET state = $2, operator = $3 WHERE id = $1", [MODEL, state, operator]);
await asOperator("UPDATE ai.provider SET state = 'ACTIVE', reason = 'set by the test run', operator = $1 WHERE id = 'openai'", [operator]);
for (const task of ["agent_plan", "agent_compose"]) {
  await asOperator("INSERT INTO ai.route (task, version, prompt_version, models, operator, reason) VALUES ($1, 1, 1, $2, $3, 'test routing')",
    [task, [MODEL], operator]);
}
await inTenant(A, boss, (tx) => setPolicy(tx, { enabled: true, providers: ["openai"], maxClassification: "personal", maxRetentionDays: 30,
  monthlyBudgetMicros: 10_000_000, maxRequestMicros: 100_000, automaticTriage: false }));
const limits = (over = {}) => inTenant(A, boss, (tx) => setAgentPolicy(tx,
  { enabled: true, disabledTools: [], maxConcurrent: 10, maxRunsPerHour: 500, ...over }));
await limits();

const source = await inTenant(A, boss, (tx) => registerSource(tx, "policies"));
// The sender is matched to a customer only because this source is registered for the connection below.
const document = await inTenant(A, boss, (tx) => createDocument(tx, source, "Returns", "policy"));
const version = await inTenant(A, boss, (tx) => submitVersion(tx, document,
  { content: "Unused items can be returned within thirty days of delivery.", audience: "customer", effectiveFrom: new Date(Date.now() - 1000), effectiveUntil: null }));
await inTenant(A, second, (tx) => publishVersion(tx, version));

const connection = (await sql(admin, `INSERT INTO app.inbound_connection (tenant_id, channel, label, secret_ref, max_per_minute, retention_days)
  VALUES ($1, 'webhook', 'agent', 'conn-agent', 600, 30) RETURNING id`, [A]))[0].id;
const whsec = "w".repeat(48);
await inTenant(A, boss, (tx) => registerIdentitySource(tx, { system: "connection", account: connection, label: "agent channel", authoritative: true }));
async function receive(text = "Can I return this within thirty days?") {
  const body = Buffer.from(JSON.stringify({ text, sender: { id: "ada-1", email: "ada@example.test" } }));
  const headers = signWebhook({ secret: whsec, messageId: `m-${randomUUID()}`, timestamp: Math.floor(Date.now() / 1000), body });
  const r = await ingest({ ingressPool, mintToken: token, secrets: async () => [whsec] },
    { connectionId: connection, headers, body, contentType: "application/json" });
  assert.equal(r.kind, "accepted");
  await relayOnce({ relayPool, appPool: app, mintToken: (t) => token(t), consumers, log() {} });
  return r.receiptId;
}

const PLAN = { steps: [{ tool: "customer.context.read", query: "" }, { tool: "knowledge.search", query: "returned within thirty days" }] };
const usage = { inputTokens: 50, outputTokens: 20 };
/** `during(name)` runs while the model is "thinking", which is where the races are. */
function model(over = {}) {
  const seen = [];
  return { seen, name: "openai", capabilities: new Set(["structured_output"]), async generate(r) {
    seen.push(r);
    await over.during?.(r.schema.name);
    const out = r.schema.name === "agent_plan" ? over.plan ?? PLAN : over.compose ?? { reply: "A colleague will confirm this.", needsHuman: false, asksCustomer: false };
    return { finish: "complete", text: JSON.stringify(out), toolCalls: [], usage, model: r.model, requestId: "req" };
  } };
}
const work = (provider) => runNext({
  inTenant: system,
  content: (id) => withTenant(contentPool, token(A), (tx) => textFor(tx, id)),
  providers: new Map([["openai", provider]]), breaker: createBreaker(), log() {}, sleep: async () => {},
  agent: (run) => runAgent(run, system, (w) => inTenant(A, run.requestedBy, w), () => {}),
});
const ask = (receipt, who = staff) => inTenant(A, who, (tx) => requestAgain(tx, "agent_reply", receipt, randomUUID()));
const taskOf = async (id) => (await sql(admin, "SELECT status, outcome FROM app.ai_task WHERE id = $1", [id]))[0];
const runOf = async (id) => (await sql(admin, "SELECT * FROM app.agent_run WHERE task_id = $1", [id]))[0];
const stepsOf = async (id) => (await sql(admin, "SELECT tool, outcome FROM app.agent_step WHERE task_id = $1 ORDER BY step", [id])).map((s) => `${s.tool}:${s.outcome}`);
const draftOf = async (id) => (await sql(admin, "SELECT * FROM app.ai_proposal WHERE task_id = $1", [id]))[0];
async function go(over, receipt, who) {
  const provider = model(over), id = await ask(receipt ?? await receive(), who);
  await work(provider);
  return { id, provider, task: await taskOf(id), run: await runOf(id), draft: await draftOf(id) };
}

// ---- the good path -------------------------------------------------------------------------------------------------------------
await check("a run reads with the requester's rights, drafts, records each step and sends nothing", async () => {
  const r = await go();
  assert.deepEqual([r.task.status, r.run.state, r.run.requested_by], ["succeeded", "completed", staff],
    `${r.task.outcome} ${r.run?.reason} steps=${await stepsOf(r.id)}`);
  assert.deepEqual(await stepsOf(r.id), ["customer.context.read:succeeded", "knowledge.search:succeeded", "reply.propose:succeeded"]);
  assert.equal(r.draft.state, "pending");
  assert.equal((await sql(admin, "SELECT count(*)::int AS n FROM app.context_access WHERE principal_id = $1", [staff]))[0].n > 0, true);
});
await check("the run-finished event carries no content", async () => {
  const events = await sql(admin, "SELECT data FROM app.event WHERE type = 'agent.run_finished'");
  assert.ok(events.length > 0 && events.every((e) => Object.keys(e.data).sort().join() === "reason,runId,state"));
});
await check("arguments are stored only as a digest", async () => {
  const rows = await sql(admin, "SELECT args_sha256 FROM app.agent_step");
  assert.ok(rows.every((x) => /^[0-9a-f]{64}$/.test(x.args_sha256)));
});

// ---- who may start and see --------------------------------------------------------------------------------------------------------
await check("a member without ai.use cannot ask for a run", async () => {
  await assert.rejects(ask(await receive(), plain), denied);
});
await check("another tenant cannot ask about this tenant's message into this tenant", async () => {
  const receipt = await receive();
  await inTenant(B, bossB, (tx) => request(tx, "agent_reply", receipt, randomUUID())).catch(() => {});
  assert.equal((await sql(admin, "SELECT count(*)::int AS n FROM app.ai_task WHERE receipt_id = $1 AND tenant_id = $2", [receipt, A]))[0].n, 0);
});
await check("another tenant sees no runs, handoffs or limits of this one", async () => {
  assert.equal((await inTenant(B, bossB, listRuns)).length, 0);
  assert.equal((await inTenant(B, bossB, listHandoffs)).length, 0);
  assert.equal((await inTenant(B, bossB, agentPolicy)).maxConcurrent, 2);
});
await check("another tenant cannot cancel a run", async () => {
  const r = await go();
  await assert.rejects(inTenant(B, bossB, (tx) => cancelRun(tx, r.id)), /no such/);
});
await check("a task nobody asked for gets no run and no model call", async () => {
  const receipt = await receive(), provider = model();
  const id = await system(async (tx) => (await tx.query(
    "INSERT INTO app.ai_task (tenant_id, task, receipt_id, correlation_id) VALUES (app.current_tenant(), 'agent_reply', $1, $2) RETURNING id",
    [receipt, randomUUID()])).rows[0].id);
  await work(provider);
  assert.deepEqual([(await taskOf(id)).outcome, provider.seen.length, await runOf(id)], ["no_requester", 0, undefined]);
});

// ---- authority changes while a run is going ------------------------------------------------------------------------------------------
await check("a requester removed while the model plans gets no tool run", async () => {
  const r = await go({ during: async (name) => { if (name === "agent_plan") {
    await sql(admin, "UPDATE app.membership SET status = 'suspended' WHERE principal_id = $1", [leaver]);
  } } }, undefined, leaver);
  assert.equal(r.task.status, "failed");
  assert.equal(r.draft, undefined);
  assert.ok((await stepsOf(r.id)).every((s) => !s.endsWith(":succeeded")));
});

// ---- switches ---------------------------------------------------------------------------------------------------------------------
await check("a workspace can switch agents off: no model is called", async () => {
  await limits({ enabled: false });
  const r = await go();
  assert.deepEqual([r.task.outcome, r.provider.seen.length, r.run], ["agent_disabled", 0, undefined]);
  await limits();
});
await check("a tool switched off while the model plans is not run", async () => {
  const r = await go({ during: async (name) => { if (name === "agent_plan") await limits({ disabledTools: ["knowledge.search"] }); } });
  assert.equal(r.draft, undefined);
  assert.ok(!(await stepsOf(r.id)).some((s) => s.startsWith("knowledge.search")));
  await limits();
});
await check("only an administrator changes agent settings", async () => {
  await assert.rejects(inTenant(A, staff, (tx) => setAgentPolicy(tx, { enabled: false, disabledTools: [], maxConcurrent: 1, maxRunsPerHour: 1 })), denied);
  await assert.rejects(system((tx) => setAgentPolicy(tx, { enabled: false, disabledTools: [], maxConcurrent: 1, maxRunsPerHour: 1 })), denied);
});
await check("the hourly limit refuses the next run before any model is called", async () => {
  await limits({ maxRunsPerHour: 0 });
  const r = await go();
  assert.deepEqual([r.task.outcome, r.provider.seen.length], ["agent_rate_limit", 0]);
  await limits();
});
await check("the platform blocks a tool for everyone; the app cannot unblock it", async () => {
  await asOperator("INSERT INTO ai.tool_block (tool, blocked, reason, operator) VALUES ('knowledge.search', true, 'blocked by the test', $1)", [operator]);
  await assert.rejects(sql(app, "UPDATE ai.tool_block SET blocked = false"), /permission denied/);
  const r = await go();
  assert.equal(r.draft, undefined);
  await asOperator("UPDATE ai.tool_block SET blocked = false, operator = $1 WHERE tool = 'knowledge.search'", [operator]);
});
await check("a retired tool stays retired", async () => {
  await asOperator("INSERT INTO ai.tool_block (tool, blocked, retired, reason, operator) VALUES ('old.tool', true, true, 'retired by the test', $1)", [operator]);
  await assert.rejects(asOperator("UPDATE ai.tool_block SET retired = false, operator = $1 WHERE tool = 'old.tool'", [operator]), /retired is final/);
  await assert.rejects(asOperator("UPDATE ai.tool_block SET blocked = false, operator = $1 WHERE tool = 'old.tool'", [operator]), /retired is final|stays blocked/);
});
await check("a disabled agent definition starts nothing", async () => {
  await asOperator("UPDATE ai.agent SET state = 'DISABLED', reason = 'disabled by the test', operator = $1", [operator]);
  assert.equal((await go()).task.outcome, "agent_disabled");
  await asOperator("UPDATE ai.agent SET state = 'ACTIVE', reason = 'enabled by the test', operator = $1", [operator]);
});
await check("definitions are versioned, immutable and written only by an operator", async () => {
  await assert.rejects(asOperator("UPDATE ai.agent_version SET max_steps = 4"), /permission denied|never removed/);
  await assert.rejects(sql(app, "INSERT INTO ai.agent_version (agent, version, purpose, tools, max_steps, max_duration_ms, reason) VALUES ('x_y_z', 1, 'support_reply', '{a}', 1, 1000, 'not allowed here')"), /permission denied/);
  await assert.rejects(asOperator(`INSERT INTO ai.agent_version (agent, version, purpose, tools, max_steps, max_duration_ms, operator, reason)
    VALUES ('support_reply', 9, 'support_reply', '{knowledge.search}', 6, 1000, $1, 'above the ceiling')`, [operator]), /check/);
});
await check("a run keeps the definition it started under", async () => {
  await asOperator(`INSERT INTO ai.agent_version (agent, version, purpose, tools, max_steps, max_duration_ms, operator, reason)
    VALUES ('support_reply', 3, 'support_reply', '{customer.context.read,knowledge.search,reply.propose}', 5, 60000, $1, 'third version')`, [operator]);
  const r = await go({ during: async (name) => { if (name === "agent_plan") {
    await asOperator("UPDATE ai.agent SET version = 3, reason = 'moved by the test', operator = $1", [operator]);
  } } });
  assert.equal(r.run.agent_version, 2); // what the migrations ship
  await assert.rejects(sql(admin, "UPDATE app.agent_run SET agent_version = 3 WHERE task_id = $1", [r.id]), /keeps the definition|not reopened/);
});

// ---- cancellation and stale workers -----------------------------------------------------------------------------------------------
await check("a person's stop takes effect before the next tool", async () => {
  const receipt = await receive(), id = await ask(receipt);
  await work(model({ during: async (name) => { if (name === "agent_plan") await inTenant(A, staff, (tx) => cancelRun(tx, id)); } }));
  assert.equal((await runOf(id)).state, "cancelled");
  assert.deepEqual(await stepsOf(id), []);
  assert.equal(await draftOf(id), undefined);
});
await check("a stop while composing leaves no draft", async () => {
  const receipt = await receive(), id = await ask(receipt);
  await work(model({ during: async (name) => { if (name === "agent_compose") await inTenant(A, staff, (tx) => cancelRun(tx, id)); } }));
  assert.equal(await draftOf(id), undefined);
});
await check("a finished run cannot be reopened, moved or cancelled", async () => {
  const r = await go();
  await assert.rejects(system((tx) => tx.query("UPDATE app.agent_run SET state = 'planning' WHERE task_id = $1", [r.id])), /not reopened/);
  await assert.rejects(inTenant(A, staff, (tx) => cancelRun(tx, r.id)), /no such/);
});
await check("a finished run accepts no new step and no new draft", async () => {
  const r = await go();
  await assert.rejects(system((tx) => tx.query(`INSERT INTO app.agent_step (tenant_id, task_id, step, tool, tool_version, args_sha256)
    VALUES (app.current_tenant(), $1, 9, 'knowledge.search', 1, $2)`, [r.id, "0".repeat(64)])), /not running/);
  await assert.rejects(system((tx) => tx.query(`INSERT INTO app.ai_proposal (tenant_id, task_id, receipt_id, kind, payload, risk)
    VALUES (app.current_tenant(), $1, $2, 'agent_reply', '{}', 'normal')`, [r.id, r.run.receipt_id])), /not running|duplicate/);
});
await check("a person cannot write a step, even while the run is going", async () => {
  let refused;
  await go({ during: async (name) => {
    if (name !== "agent_compose") return;
    const running = (await sql(admin, "SELECT task_id FROM app.agent_run WHERE state = 'composing'"))[0].task_id;
    refused = await inTenant(A, boss, (tx) => tx.query(`INSERT INTO app.agent_step (tenant_id, task_id, step, tool, tool_version, args_sha256)
      VALUES (app.current_tenant(), $1, 8, 'x.y', 1, $2)`, [running, "0".repeat(64)])).catch((e) => e.message);
  } });
  assert.match(String(refused), denied);
});
await check("run history is never removed", async () => {
  await assert.rejects(sql(admin, "DELETE FROM app.agent_step"), /never removed/);
  await assert.rejects(inTenant(A, boss, (tx) => tx.query("DELETE FROM app.agent_run")), /permission denied/);
});
await check("a run taken over after a paid request is not sent again", async () => {
  const receipt = await receive(), id = await ask(receipt);
  await assert.rejects(runNext({
    inTenant: system, content: (x) => withTenant(contentPool, token(A), (tx) => textFor(tx, x)),
    providers: new Map([["openai", model()]]), breaker: createBreaker(), log() {},
    agent: async (run) => { await run.ask("agent_plan", "framed message"); throw new Error("the worker stopped"); },
  }), /stopped/);
  await sql(admin, "ALTER TABLE app.ai_task DISABLE TRIGGER USER"); // ageing the row, as if the worker stopped
  await sql(admin, "UPDATE app.ai_task SET started_at = now() - interval '11 minutes' WHERE id = $1", [id]);
  await sql(admin, "ALTER TABLE app.ai_task ENABLE TRIGGER USER");
  const provider = model();
  await work(provider);
  assert.deepEqual([(await taskOf(id)).status, provider.seen.length], ["failed", 0]);
});

// ---- handoff ---------------------------------------------------------------------------------------------------------------------
await check("a refused plan is handed to a person, who takes and closes it once", async () => {
  const r = await go({ plan: { steps: [] , extra: 1 } });
  const open = (await inTenant(A, staff, listHandoffs)).find((h) => h.id === r.id);
  assert.equal(open?.state, "open");
  await assert.rejects(inTenant(A, staff, (tx) => resolveHandoff(tx, r.id, "closing without taking it first")), /no such claimed/);
  await inTenant(A, staff, (tx) => claimHandoff(tx, r.id));
  await assert.rejects(inTenant(A, second, (tx) => claimHandoff(tx, r.id)), /no such open/);
  await inTenant(A, staff, (tx) => resolveHandoff(tx, r.id, "replied to the customer by hand"));
});
await check("nobody opens a handoff by hand, and a member cannot work one", async () => {
  await assert.rejects(system((tx) => tx.query("INSERT INTO app.agent_handoff (tenant_id, task_id, receipt_id, reason, run_state) VALUES (app.current_tenant(), $1, $1, 'x', 'failed')", [randomUUID()])), /opened only by a run ending/);
  const r = await go({ plan: { steps: [{ tool: "refund.issue", query: "" }] } });
  await assert.rejects(inTenant(A, plain, (tx) => claimHandoff(tx, r.id)), /denied|no such/);
});

// ---- approval against current knowledge --------------------------------------------------------------------------------------------
await check("a draft cannot be approved once what it read is withdrawn", async () => {
  const r = await go();
  assert.equal(r.draft.state, "pending");
  await inTenant(A, second, (tx) => withdrawVersion(tx, version, "withdrawn by the agent test run"));
  await assert.rejects(inTenant(A, boss, (tx) => decide(tx, r.draft.id, true, "approving a stale draft")), /no longer published/);
  await inTenant(A, boss, (tx) => decide(tx, r.draft.id, false, "rejected because it is stale"));
});

process.exit(failed ? 1 : 0);
