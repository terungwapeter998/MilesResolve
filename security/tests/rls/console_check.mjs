// Every console route is refused to a member of the tenant who holds none of the permissions it needs. Each route is then
// called by someone who does, on the same data, so a refusal cannot come from a bad request or a missing record.
// Run by run_console_tests.py. usage: node console_check.mjs <port>
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import pg from "pg";
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";
import { withTenant } from "../../../libs/tenant-context/src/with-tenant.ts";
import { createConsoleHandler } from "../../../apps/console/api.ts";
import { enqueue, request } from "../../../modules/ai-runtime/api/index.ts";
import { createRun, moveRun } from "../../../modules/agent-runtime/api/index.ts";
import { addRelationship, createCustomer, merge, resolve, reverseMerge } from "../../../modules/customer/api/index.ts";
import { createDocument, publishVersion, registerSource as knowledgeSource, submitVersion, withdrawVersion } from "../../../modules/knowledge/api/index.ts";
import { ingest, signWebhook } from "../../../modules/interaction/api/index.ts";

const port = Number(process.argv[2]);
const KEY = Buffer.from(process.env.MR_TEST_KEY, "hex");
const A = "aaaaaaaa-0000-0000-0000-000000000000";
const [admin, app, ingressPool, contentPool] = ["postgres", "mr_app", "mr_ingress", "mr_content"]
  .map((user) => new pg.Pool({ host: "127.0.0.1", port, database: "mr", user, max: 6 }));
const token = (principalId) =>
  mintTenantToken({ tenantId: A, kid: "k1", key: KEY, now: Math.floor(Date.now() / 1000), ...(principalId ? { principalId, mfa: true } : {}) });
const inTenant = (who, work) => withTenant(app, token(who), work);
const sql = async (text, v) => (await admin.query(text, v)).rows;

async function person(role) {
  const id = (await sql("INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id"))[0].id;
  const m = (await sql("INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ($1, $2, 'active') RETURNING id", [A, id]))[0].id;
  await sql("INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) VALUES ($1, $2, $3, $2)", [A, m, role]);
  return id;
}
// "member" is the role with no permission over customers or AI. Second factor given, so step-up is never the reason.
const [boss, steward, agent, member] = [await person("tenant_admin"), await person("identity_steward"),
  await person("support_agent"), await person("member")];

// ---- records for every route to act on ----------------------------------------------------------------------------------------
for (const account of ["console-crm", "console-shop"]) {
  await inTenant(boss, (tx) => tx.query(`INSERT INTO app.identity_source (tenant_id, system, account, label, authoritative)
    VALUES (app.current_tenant(), 'provider', $1, $1, true)`, [account]));
}
const say = (account, assertion) => inTenant(undefined, (tx) =>
  resolve(tx, { system: "provider", account, recordId: `r-${randomUUID()}`, observedAt: new Date(), assertion }));
const customer = async (account = "console-crm", extra = {}) => (await say(account, { externalId: `x-${randomUUID()}`, ...extra })).customerId;
const why = "confirmed by the test, with a reason long enough";

const shown = await customer();
const erasable = await customer();
const [left, right] = [await customer("console-crm", { email: "pair@console.test" }), await customer("console-shop", { email: "pair@console.test" })];
const [from, to] = [await customer(), await customer("console-shop")];
const [openFrom, openTo] = [await customer(), await customer("console-shop")];
const reversible = await inTenant(steward, (tx) => merge(tx, openFrom, openTo, why));
const [backFrom, backTo] = [await customer(), await customer("console-shop")];
const reversed = await inTenant(steward, (tx) => merge(tx, backFrom, backTo, why));
// Something that reached the survivor while the two were one, so that there is something to move back.
const [{ value: known }] = await sql("SELECT value FROM app.customer_identifier WHERE customer_id = $1 AND kind = 'external' AND value IN " +
  "(SELECT value FROM app.customer_identifier WHERE kind = 'external') LIMIT 1", [backTo]);
await say("console-shop", { externalId: known, email: "late@console.test" });
await inTenant(steward, (tx) => reverseMerge(tx, reversed, why));
const [{ id: arrived }] = await sql("SELECT id FROM app.customer_identifier WHERE value = 'late@console.test'");

const [{ id: connection }] = await sql(`INSERT INTO app.inbound_connection (tenant_id, channel, label, secret_ref, max_per_minute, retention_days)
  VALUES ($1, 'webhook', 'console', 'conn-console', 60, 30) RETURNING id`, [A]);
const whsec = "w".repeat(48);
async function receive() {
  const body = Buffer.from(JSON.stringify({ text: "where is my order" }));
  const headers = signWebhook({ secret: whsec, messageId: `m-${randomUUID()}`, timestamp: Math.floor(Date.now() / 1000), body });
  const got = await ingest({ ingressPool, mintToken: () => token(), secrets: async () => [whsec] },
    { connectionId: connection, headers, body, contentType: "application/json" });
  assert.equal(got.kind, "accepted");
  return got.receiptId;
}
const receipt = await receive();
const proposalReceipt = await receive();
const proposal = await inTenant(undefined, async (tx) => {
  const task = await enqueue(tx, "triage", proposalReceipt, randomUUID());
  return (await tx.query(`INSERT INTO app.ai_proposal (tenant_id, task_id, receipt_id, kind, payload, risk, risk_reasons)
    VALUES (app.current_tenant(), $1, $2, 'triage', '{}', 'normal', '{}') RETURNING id`, [task, proposalReceipt])).rows[0].id;
});

const claimed = await customer("console-crm", { email: "claim@console.test" });
const [{ id: claim }] = await sql("SELECT id FROM app.customer_identifier WHERE customer_id = $1 AND value = 'claim@console.test'", [claimed]);

// Knowledge: boss writes, publisher decides, so that nobody decides on their own text.
const publisher = await person("knowledge_publisher");
const sourceId = await inTenant(boss, (tx) => knowledgeSource(tx, "console handbook"));
const spare = await inTenant(boss, (tx) => knowledgeSource(tx, "console old handbook"));
const documentId = await inTenant(boss, (tx) => createDocument(tx, sourceId, "Returns"));
const version = async (document = documentId, content = "# Returns\n\nParcels may be sent back within thirty days.") =>
  inTenant(boss, (tx) => submitVersion(tx, document, { content, audience: "internal", effectiveFrom: new Date(Date.now() - 1000) }));
const another = async (title) => version(await inTenant(boss, (tx) => createDocument(tx, sourceId, title)));
const [toPublish, toReject, toWithdraw, toPurge] = [await another("A"), await another("B"), await another("C"), await another("D")];
await inTenant(publisher, (tx) => publishVersion(tx, toWithdraw));
await inTenant(publisher, (tx) => publishVersion(tx, toPurge));
await inTenant(publisher, (tx) => withdrawVersion(tx, toPurge, why));

// Agent runs: one handed off (to claim), one claimed (to close), one still going (to cancel).
async function run(endIn) {
  const about = await receive();
  const id = await inTenant(boss, (tx) => request(tx, "agent_reply", about, randomUUID()));
  await inTenant(undefined, async (tx) => {
    await createRun(tx, id, about, boss);
    await moveRun(tx, id, "received", "planning", "");
    if (endIn) await moveRun(tx, id, "planning", endIn, "set_by_the_test");
  });
  return id;
}
const [handed, taken, going] = [await run("handed_off"), await run("handed_off"), await run("")];
await inTenant(agent, (tx) => tx.query("UPDATE app.agent_handoff SET state = 'claimed' WHERE task_id = $1", [taken]));

// Sends in each state a person can act on. Written directly, past the triggers, because reaching them for real needs an
// operator and a delivery address: action_check.mjs does that. These rows only give each route something to act on.
async function approvedDraft() {
  const about = await receive();
  const task = await inTenant(undefined, (tx) => enqueue(tx, "triage", about, randomUUID()));
  const [{ id }] = await sql(`INSERT INTO app.ai_proposal (tenant_id, task_id, receipt_id, kind, payload, risk, state)
    VALUES ($1, $2, $3, 'reply_draft', '{"reply":"Thank you."}', 'normal', 'approved') RETURNING id`, [A, task, about]);
  return { id, about };
}
const digest = "a".repeat(64);
async function send(state) {
  const d = await approvedDraft();
  const [{ id }] = await sql(`INSERT INTO app.action (tenant_id, proposal_id, receipt_id, connection_id, content_sha256, endpoint_sha256,
    state, requested_by, request_reason, started_at) VALUES ($1, $2, $3, $4, $5, $5, $6, $7, 'set up by the console test', now()) RETURNING id`,
    [A, d.id, d.about, connection, digest, state, agent]);
  return id;
}
await sql("ALTER TABLE app.ai_proposal DISABLE TRIGGER USER"); // a draft already decided, written directly
const fresh = await approvedDraft();
await sql("ALTER TABLE app.action DISABLE TRIGGER USER");
const [toApprove, toRefuse, toRevoke, toCancel, toSettle] = [await send("awaiting_approval"), await send("awaiting_approval"),
  await send("approved"), await send("awaiting_approval"), await send("unknown")];
await sql("ALTER TABLE app.action ENABLE TRIGGER USER");
await sql("ALTER TABLE app.ai_proposal ENABLE TRIGGER USER");

const [{ id: connectionId }] = await sql("SELECT id FROM app.inbound_connection WHERE tenant_id = $1 LIMIT 1", [A]);
const [{ id: identitySourceId }] = await sql("SELECT id FROM app.identity_source WHERE tenant_id = $1 AND account = 'console-crm'", [A]);
const organisation = await inTenant(steward, (tx) => createCustomer(tx, "organisation"));
const person2 = await customer();
await inTenant(steward, (tx) => addRelationship(tx, { personId: person2, organisationId: organisation, relation: "owner",
  sourceId: identitySourceId }));
const [{ id: related }] = await sql("SELECT id FROM app.customer_relationship WHERE person_id = $1", [person2]);
const cancellable = await inTenant(undefined, async (tx) => enqueue(tx, "triage", await receive(), randomUUID()));

// ---- the routes, each with a request that succeeds for the person named ---------------------------------------------------------
const policy = { enabled: false, automaticTriage: false, providers: [], maxClassification: "personal", maxRetentionDays: null,
  monthlyBudgetMicros: 0, maxRequestMicros: 0 };
const routes = [
  ["GET", "/api/customers", agent],
  ["GET", `/api/customers/${shown}/context`, agent],
  ["GET", `/api/customers/${shown}/context?sensitive=1`, steward],
  ["GET", `/api/customers/${to}/merges`, steward],
  ["GET", "/api/messages", agent],
  ["GET", `/api/messages/${receipt}`, agent],
  ["POST", `/api/messages/${await receive()}/link`, boss, { customerId: shown }],
  ["POST", `/api/messages/${await receive()}/customer`, boss, { kind: "individual" }],
  ["GET", "/api/identity/uncertain", steward],
  ["GET", `/api/trace/${randomUUID()}`, agent],
  ["GET", "/api/duplicates", steward],
  ["GET", `/api/compare?a=${left}&b=${right}`, steward],
  ["GET", `/api/merges/${reversed}/arrivals`, steward],
  ["GET", "/api/sources", boss],
  ["POST", "/api/sources", boss, { system: "provider", account: "console-new", label: "New source", authoritative: false }],
  ["POST", `/api/identifiers/${claim}/verify`, boss, { method: "checked by the test" }],
  ["POST", `/api/identifiers/${claim}/unlink`, boss, {}],
  ["GET", "/api/ai", agent],
  ["POST", "/api/ai/policy", boss, policy],
  ["POST", "/api/ai/tasks", agent, { task: "triage", receiptId: receipt }],
  ["POST", "/api/ai/tasks", agent, { task: "reply_draft", receiptId: receipt }],
  ["POST", "/api/ai/tasks", agent, { task: "interpret", receiptId: receipt }],
  ["GET", `/api/receipts/${receipt}/interpretations`, agent],
  ["POST", `/api/ai/proposals/${proposal}`, agent, { approve: false, reason: why }],
  ["GET", "/api/retention", agent],
  ["POST", "/api/duplicates/reject", steward, { a: left, b: right, reason: why }],
  ["POST", "/api/merge", steward, { sourceId: from, survivorId: to, reason: why }],
  ["POST", `/api/merges/${reversible}/reverse`, steward, { reason: why }],
  ["POST", `/api/merges/${reversed}/reassign`, steward, { identifiers: [arrived], reason: why }],
  ["POST", `/api/customers/${erasable}/erase`, boss, { reason: why }],
  ["POST", "/api/retention", boss, { days: 365 }],
  ["GET", "/api/agent/runs", agent],
  ["GET", `/api/agent/runs/${handed}/trace`, agent],
  ["GET", "/api/agent/operations", agent],
  ["GET", "/api/agent/handoffs", agent],
  ["POST", `/api/agent/handoffs/${handed}/claim`, agent, {}],
  ["POST", `/api/agent/handoffs/${taken}/resolve`, agent, { reason: why }],
  ["POST", `/api/agent/runs/${going}/cancel`, agent, {}],
  ["GET", "/api/agent/policy", agent],
  ["POST", "/api/agent/policy", boss, { enabled: true, disabledTools: [], maxConcurrent: 2, maxRunsPerHour: 30 }],
  ["GET", "/api/actions", agent],
  ["POST", "/api/actions", agent, { proposalId: fresh.id, reason: why }],
  ["GET", "/api/actions/policy", agent],
  ["POST", "/api/actions/policy", boss, { enabled: false, allowHighRisk: false, maxPerDay: 0, reason: why }],
  ["GET", `/api/actions/${toApprove}`, agent],
  ["POST", `/api/actions/${toApprove}/approve`, boss, { contentSha256: digest, reason: why }],
  ["POST", `/api/actions/${toRefuse}/reject`, boss, { reason: why }],
  ["POST", `/api/actions/${toRevoke}/revoke`, boss, { reason: why }],
  ["POST", `/api/actions/${toCancel}/cancel`, agent, {}],
  ["POST", `/api/actions/${toSettle}/reconcile`, boss, { wasSent: true, reason: why }],
  ["GET", "/api/knowledge", agent],
  ["GET", `/api/knowledge/versions/${toPublish}`, boss],
  ["POST", "/api/knowledge/search", agent, { query: "parcels", purpose: "support" }],
  ["POST", "/api/knowledge/sources", boss, { label: "console new handbook" }],
  ["POST", "/api/knowledge/documents", boss, { sourceId, title: "Delivery" }],
  ["POST", `/api/knowledge/documents/${documentId}/versions`, boss,
    { content: "Delivery takes two days.", audience: "customer", effectiveFrom: "2026-01-01T00:00:00Z", effectiveUntil: null }],
  ["POST", `/api/knowledge/versions/${toPublish}/publish`, publisher, {}],
  ["POST", `/api/knowledge/versions/${toReject}/reject`, publisher, { reason: why }],
  ["POST", `/api/knowledge/versions/${toWithdraw}/withdraw`, publisher, { reason: why }],
  ["POST", `/api/knowledge/versions/${toPurge}/purge`, publisher, {}],
  ["POST", `/api/knowledge/sources/${spare}/revoke`, publisher, { reason: why }],
  ["GET", "/api/connections", boss],
  ["POST", "/api/connections", boss, { channel: "webhook", secretName: "console_new", label: "New", maxPerMinute: 10, retentionDays: 30 }],
  ["POST", `/api/connections/${connectionId}`, boss, { label: "Renamed", maxPerMinute: 10, retentionDays: 30 }],
  ["GET", "/api/manual-sources", steward],
  ["POST", "/api/customers", steward, { kind: "individual" }],
  ["POST", `/api/customers/${shown}/identifiers`, steward, { kind: "email", value: "added@console.test", sourceId: identitySourceId }],
  ["POST", `/api/customers/${shown}/facts`, steward, { attribute: "company_name", value: "Acme", sourceId: identitySourceId }],
  ["POST", "/api/relationships", steward, { personId: shown, organisationId: organisation, relation: "owner", sourceId: identitySourceId }],
  ["POST", `/api/relationships/${related}/end`, steward, {}],
  ["GET", `/api/customers/${shown}/export`, boss],
  ["GET", `/api/customers/${to}/reassignments`, steward],
  ["POST", "/api/reassignments/LATEST/undo", steward, { reason: why }],
  ["POST", "/api/duplicates/scan", steward, {}],
  ["POST", `/api/ai/tasks/${cancellable}/cancel`, agent, {}],
  ["POST", `/api/agent/handoffs/${handed}/assign`, boss, { dueAt: "2030-01-01T00:00:00Z" }],
  ["POST", `/api/sources/${identitySourceId}/revoke`, boss, {}],
  ["POST", `/api/connections/${connectionId}/revoke`, boss, {}],
];

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.stack?.split("\n").slice(0, 60).join(" | ")}`); }
}
const server = createServer(createConsoleHandler({ appPool: app, contentPool, auth: async (_q, res) => void res.end(), log: () => {} }));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const call = async ([method, path], who, body) => {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method,
    headers: { authorization: `Bearer ${token(who)}`, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json() };
};

await check("the table above covers every route the console declares", async () => {
  const source = readFileSync(new URL("../../../apps/console/api.ts", import.meta.url), "utf8");
  const declared = [...source.matchAll(/\[\s*"(GET|POST|PUT|PATCH|DELETE)",\s*\/(\^.*?\$)\/,/g)];
  assert.ok(declared.length >= 18, `only ${declared.length} routes read from api.ts: has the route table changed shape?`);
  assert.equal(declared.length, [...source.matchAll(/\[\s*"(GET|POST|PUT|PATCH|DELETE)",/g)].length, "a route was not understood");
  const missing = declared.filter(([, method, pattern]) => !routes.some(([m, path]) => m === method && new RegExp(pattern).test(path.split("?")[0])));
  assert.deepEqual(missing.map(([, method, pattern]) => `${method} ${pattern}`), []);
});

for (const route of routes) {
  const [method, path, allowed, body] = route;
  const name = `${method} ${path.replaceAll(/[0-9a-f-]{36}/g, ":id")}${body?.task ? ` (${body.task})` : ""}`;
  await check(`${name}: refused to a member without permission, answered to one with it`, async () => {
    if (path.includes("LATEST")) { // what an earlier case in this table made
      const [made] = await sql("SELECT id FROM app.customer_reassignment WHERE tenant_id = $1 LIMIT 1", [A]);
      route[1] = path.replace("LATEST", made.id);
    }
    assert.deepEqual(await call(route, member, body), { status: 403, body: { error: "you do not have permission to do this" } });
    const ok = await call(route, allowed, body);
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
  });
}

// Every route in every route file, not only those with a case above: someone who may only see who is in the workspace gets
// nothing out of any of them. Ids are random, so a success here would mean the route answered without asking first.
await check("no console route answers a member who holds only membership.read", async () => {
  const dir = new URL("../../../apps/console/", import.meta.url);
  const answered = [];
  let seen = 0;
  for (const file of readdirSync(dir).filter((f) => f === "api.ts" || f.endsWith("-routes.ts"))) {
    for (const [, method, pattern] of readFileSync(new URL(file, dir), "utf8").matchAll(/\[\s*"(GET|POST|PUT|PATCH|DELETE)",\s*\/(\^.*?\$)\/,/g)) {
      const path = pattern.slice(1, -1).replaceAll("\\/", "/").replaceAll(/\((?:\?:)?(\[[^)]*\][^)]*)\)/g, () => randomUUID())
        .replaceAll(/\(([a-z_|.-]+)\)/g, (_, words) => words.split("|")[0]);
      const { status, body } = await call([method, path], member, method === "GET" ? undefined : {});
      seen++;
      if (status < 300 || status >= 500) answered.push(`${method} ${path.replaceAll(/[0-9a-f-]{36}/g, ":id")} -> ${status} ${JSON.stringify(body).slice(0, 80)}`);
    }
  }
  assert.ok(seen > 300, `only ${seen} routes found`);
  // Answered without a permission by design: the caller's own things, platform catalogues, and lists that row security
  // filters. Anything else that answers must be added here with a reason, or refused.
  const own = [/^GET \/api\/authorization\/(operations|decisions(\/:id)?) /, /^GET \/api\/evaluation\/runs\/:id\/regression /,
    /^GET \/api\/integrations /, /^(GET|POST) \/api\/(support|workspace)\/notifications(\/:id(\/dismiss)?)? /,
    /^GET \/api\/workspace\/(me|reviews|settings) /];
  for (let i = answered.length - 1; i >= 0; i--) if (own.some((r) => r.test(answered[i])) && / -> 2/.test(answered[i])) answered.splice(i, 1);
  assert.deepEqual(answered, [], `\n${answered.join("\n")}`);
});

const get = (path, who) => call(["GET", path], who);
const post = (path, who, body) => call(["POST", path], who, body);

await check("the knowledge list names each version's state, what is in force and what the reader submitted", async () => {
  const listed = (await get("/api/knowledge", boss)).body;
  assert.ok(listed.sources.some((x) => x.id === spare && x.state === "revoked"));
  const a = listed.documents.flatMap((d) => d.versions).find((v) => v.id === toPublish);
  assert.deepEqual([a.number, a.state, a.current, a.mine], [1, "published", true, true]);
  // A reader without write or publish sees only what may be served.
  const seen = (await get("/api/knowledge", agent)).body.documents.flatMap((d) => d.versions);
  assert.deepEqual([...new Set(seen.map((v) => v.state))], ["published"]);
  assert.equal((await get(`/api/knowledge/versions/${toReject}`, agent)).status, 404);
  assert.match((await get(`/api/knowledge/versions/${toPublish}`, agent)).body.content, /thirty days/);
});

await check("whoever submitted a version is told that someone else must publish it", async () => {
  const mine = await version();
  assert.deepEqual(await post(`/api/knowledge/versions/${mine}/publish`, boss, {}),
    { status: 403, body: { error: "someone else must publish what you submitted" } });
});

await check("a long document is accepted; a malformed version is refused before anything is written", async () => {
  const path = `/api/knowledge/documents/${documentId}/versions`;
  const good = { content: "word ".repeat(30_000), audience: "internal", effectiveFrom: "2026-01-01T00:00:00Z" };
  assert.equal((await post(path, boss, good)).status, 200);
  for (const bad of [{ ...good, content: "  " }, { ...good, content: "x".repeat(200_001) }, { ...good, audience: "all" },
    { ...good, effectiveFrom: "yesterday" }, { ...good, effectiveUntil: 5 }]) {
    assert.equal((await post(path, boss, bad)).status, 400, JSON.stringify(Object.keys(bad)));
  }
  // Only this route takes a long body.
  assert.equal((await post("/api/knowledge/sources", boss, { label: "x".repeat(20_000) })).status, 400);
});

await check("an uploaded web page is stored as its text; a file that cannot be read is refused", async () => {
  const path = `/api/knowledge/documents/${documentId}/versions`;
  const file = (format, s) => ({ format, content: Buffer.from(s).toString("base64"), audience: "internal", effectiveFrom: "2026-01-01T00:00:00Z" });
  const made = await post(path, boss, file("html", "<h1>Refunds</h1><script>no()</script><p>Within ten days.</p>"));
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.equal((await get(`/api/knowledge/versions/${made.body.id}`, boss)).body.content, "# Refunds\n\nWithin ten days.");
  assert.deepEqual(await post(path, boss, file("docx", "not a zip")), { status: 400, body: { error: "not a readable Word document" } });
  assert.equal((await post(path, boss, file("html", "<script>only()</script>"))).status, 400);
  assert.equal((await post(path, boss, { ...file("html", "x"), content: "not base64!" })).status, 400);
  assert.equal((await post(path, boss, { ...file("html", "x"), format: "rtf" })).status, 400);
});

await check("an uploaded PDF is stored as its text, and is not read for someone who may not add it", async () => {
  const path = `/api/knowledge/documents/${documentId}/versions`;
  const stream = "BT /F1 12 Tf 72 700 Td (Warranty lasts two years.) Tj ET";
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Count 1 /Kids [4 0 R] >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents 5 0 R >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let raw = "%PDF-1.4\n";
  const offsets = objects.map((o, i) => { const at = raw.length; raw += `${i + 1} 0 obj\n${o}\nendobj\n`; return at; });
  const xref = raw.length;
  raw += `xref\n0 6\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  raw += `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  const file = (s) => ({ format: "pdf", content: Buffer.from(s).toString("base64"), audience: "internal", effectiveFrom: "2026-01-01T00:00:00Z" });
  const made = await post(path, boss, file(raw));
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.equal((await get(`/api/knowledge/versions/${made.body.id}`, boss)).body.content, "Warranty lasts two years.");
  assert.deepEqual(await post(path, boss, file("not a pdf")), { status: 400, body: { error: "not a readable PDF" } });
  // Refused before the file is opened: a bad file gets the same answer as a good one.
  assert.equal((await post(path, member, file("not a pdf"))).status, 403);
});

server.close();
server.closeAllConnections();
await Promise.all([admin.end(), app.end(), ingressPool.end()]);
process.exitCode = failed ? 1 : 0;
