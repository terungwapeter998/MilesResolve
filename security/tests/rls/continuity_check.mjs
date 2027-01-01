// Phase 24 against a real database: conversations across two channels through the console's routes, then what someone with
// the application's own database login and a valid token could try. Ids (S-nnn) are those of the adversarial catalogue.
// Run by run_continuity_tests.py. usage: node continuity_check.mjs <port>
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import pg from "pg";
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";
import { withTenant } from "../../../libs/tenant-context/src/with-tenant.ts";
import { createConsoleHandler } from "../../../apps/console/api.ts";

const port = Number(process.argv[2]);
const KEY = Buffer.from(process.env.MR_TEST_KEY, "hex");
const A = "aaaaaaaa-0000-0000-0000-000000000000", B = "bbbbbbbb-0000-0000-0000-000000000000";
const [admin, app] = ["postgres", "mr_app"].map((user) => new pg.Pool({ host: "127.0.0.1", port, database: "mr", user, max: 8 }));
const sql = async (text, v) => (await admin.query(text, v)).rows;

const tenantOf = new Map();
async function person(roles, tenant = A) {
  const id = (await sql("INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id"))[0].id;
  const m = (await sql("INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ($1, $2, 'active') RETURNING id", [tenant, id]))[0].id;
  for (const role of roles) await sql("INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) VALUES ($1, $2, $3, $2)", [tenant, m, role]);
  tenantOf.set(id, tenant);
  return id;
}
const token = (who) => mintTenantToken({ tenantId: tenantOf.get(who), kid: "k1", key: KEY, now: Math.floor(Date.now() / 1000), principalId: who, mfa: true });
const inTenant = (who, work) => withTenant(app, token(who), work);

const server = createServer(createConsoleHandler({ appPool: app, auth: async (_q, res) => void res.end(), log: () => {} }));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
async function call(method, path, who, body) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/continuity${path}`, { method,
    headers: { authorization: `Bearer ${token(who)}`, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, body: await res.json() };
}
async function ok(method, path, who, body) {
  const got = await call(method, path, who, body);
  assert.equal(got.status, 200, `${method} ${path}: ${got.status} ${got.body.error}`);
  return got.body;
}
async function refused(promise, status, pattern) {
  const got = await promise;
  assert.equal(got.status, status, `${got.status} ${JSON.stringify(got.body)}`);
  if (pattern) assert.match(got.body.error, pattern);
}
const results = [];
async function check(name, work) {
  try {
    await work();
    results.push(`PASS ${name}`);
  } catch (error) {
    results.push(`FAIL ${name}: ${String(error.message).replaceAll("\n", " ").slice(0, 500)}`);
  }
}

// ---- the world: two channels in A, one in B ----
const connection = async (tenant, channel) => (await sql(
  "INSERT INTO app.inbound_connection (tenant_id, channel, label, secret_ref) VALUES ($1, $2, $3, 'test/secret') RETURNING id",
  [tenant, channel, `${channel} line`]))[0].id;
const web = await connection(A, "webhook"), mail = await connection(A, "email"), other = await connection(B, "webhook");
let n = 0;
/** A message as intake stores it. minutesAgo places it in time; the insert trigger stamps now, so it is moved afterwards. */
async function message(connectionId, sender, { tenant = A, customer = null } = {}) {
  const id = (await sql(
    `INSERT INTO app.inbound_receipt (tenant_id, connection_id, provider_message_id, body_sha256, content_type, body, signed_at, secret_slot,
       normalization_version, status, correlation_id)
     VALUES ($1, $2, $3, $4, 'application/json', '{}', now(), 0, 1, 'accepted', $5) RETURNING id`,
    [tenant, connectionId, `provider-msg-${++n}`, createHash("sha256").update("{}").digest("hex"), randomUUID()]))[0].id;
  if (sender) await sql("INSERT INTO app.interaction_sender (tenant_id, receipt_id, email) VALUES ($1, $2, $3)", [tenant, id, sender]);
  if (customer) {
    // Phase 9's link, written as that subsystem would have left it
    await admin.query("ALTER TABLE app.interaction_customer DISABLE TRIGGER ALL");
    await sql("INSERT INTO app.interaction_customer (tenant_id, receipt_id, customer_id, decision_id) VALUES ($1, $2, $3, $4)", [tenant, id, customer, randomUUID()]);
    await admin.query("ALTER TABLE app.interaction_customer ENABLE TRIGGER ALL");
  }
  return id;
}
async function customer(email, state) {
  await admin.query("ALTER TABLE app.customer_entity DISABLE TRIGGER ALL; ALTER TABLE app.customer_identifier DISABLE TRIGGER ALL");
  const id = (await sql("INSERT INTO app.customer_entity (tenant_id, id, kind, created_via) VALUES ($1, gen_random_uuid(), 'individual', 'manual') RETURNING id", [A]))[0].id;
  await admin.query("ALTER TABLE app.customer_identifier ALTER COLUMN source_id DROP NOT NULL");
  await sql(`INSERT INTO app.customer_identifier (tenant_id, customer_id, kind, value, state, source_id, verification_method, verified_at)
             VALUES ($1, $2, 'email', $3, $4, NULL, CASE WHEN $4 = 'verified' THEN 'test' END, CASE WHEN $4 = 'verified' THEN now() END)`,
    [A, id, email, state]);
  await admin.query("ALTER TABLE app.customer_entity ENABLE TRIGGER ALL; ALTER TABLE app.customer_identifier ENABLE TRIGGER ALL");
  return id;
}

const agent = await person(["tenant_admin"]);
const second = await person(["support_agent"]);
const member = await person(["member"]);
const stranger = await person(["tenant_admin"], B);
const why = "offered during the test, with a reason";

const place = async () => inTenant(agent, async (tx) => (await import("../../../modules/continuity/api/index.ts")).associatePending(tx, { settleSeconds: 0 }));
const conversationOf = async (receipt) => (await sql("SELECT conversation_id AS c FROM app.conversation_interaction WHERE receipt_id = $1", [receipt]))[0]?.c;
const decisionOf = async (receipt) => (await sql(
  "SELECT d.outcome, d.evidence FROM app.conversation_interaction i JOIN app.continuity_decision d ON d.id = i.decision_id WHERE i.receipt_id = $1", [receipt]))[0];

const verified = await customer("ada@example.test", "verified");
const unverified = await customer("bo@example.test", "observed");

const first = await message(web, "ada@example.test", { customer: verified });
const again = await message(web, "ada@example.test", { customer: verified });
const across = await message(mail, "ada@example.test", { customer: verified });
const bo1 = await message(web, "bo@example.test", { customer: unverified });
const bo2 = await message(mail, "bo@example.test", { customer: unverified });
const anonymous = await message(web, null);
const sameAddressNoCustomer = await message(mail, "carol@example.test");
const sameAddressOtherLine = await message(web, "carol@example.test");

await check("S-018 the same sender continues, a verified customer crosses channels", async () => {
  await place();
  assert.equal(await conversationOf(again), await conversationOf(first));
  assert.equal(await conversationOf(across), await conversationOf(first));
  assert.deepEqual(await decisionOf(across), { outcome: "CONTINUITY_CONFIRMED", evidence: "verified_customer" });
});
await check("S-019 a matching address that nobody verified does not cross channels", async () => {
  assert.notEqual(await conversationOf(bo2), await conversationOf(bo1));
  assert.equal((await decisionOf(bo2)).outcome, "CONTINUITY_CANDIDATE");
  assert.notEqual(await conversationOf(sameAddressOtherLine), await conversationOf(sameAddressNoCustomer));
});
await check("S-020 a message from nobody stands alone", async () => {
  assert.equal((await decisionOf(anonymous)).outcome, "IDENTITY_UNRESOLVED");
});
await check("S-021 placing again changes nothing", async () => {
  const [{ before }] = await sql("SELECT count(*)::int AS before FROM app.continuity_decision");
  assert.equal(await place(), 0);
  const [{ after }] = await sql("SELECT count(*)::int AS after FROM app.continuity_decision");
  assert.equal(after, before);
});

await check("S-022 the database refuses a join whose evidence does not hold", async () => {
  const target = await conversationOf(first);
  for (const evidence of ["same_sender", "verified_customer", "handoff_code", "none"]) {
    await assert.rejects(inTenant(agent, (tx) => tx.query(
      `INSERT INTO app.continuity_decision (tenant_id, receipt_id, outcome, evidence, rule_version, conversation_id)
       VALUES (app.current_tenant(), $1, 'CONTINUITY_CONFIRMED', $2, 'forged', $3)`, [anonymous, evidence, target])), /evidence named does not hold/);
  }
});
await check("S-023 two customers are never joined, even by a person", async () => {
  await refused(call("POST", `/conversations/${await conversationOf(first)}/messages`, agent, { receiptId: bo1 }), 409, /different customers/);
});
await check("S-024 a decision is never rewritten and a message never dropped", async () => {
  await assert.rejects(inTenant(agent, (tx) => tx.query("UPDATE app.continuity_decision SET evidence = 'none'")), /permission denied/);
  await assert.rejects(inTenant(agent, (tx) => tx.query("DELETE FROM app.conversation_interaction")), /permission denied/);
  await assert.rejects(inTenant(agent, (tx) => tx.query("UPDATE app.conversation SET customer_id = $1 WHERE customer_id = $2",
    [unverified, verified])), /already belongs/);
});

let code, offered;
const source = await conversationOf(sameAddressNoCustomer);
await check("S-025 a handoff code joins the message that carries it, once", async () => {
  offered = await ok("POST", `/conversations/${source}/handoffs`, agent, { connectionId: web, hours: 1, reason: why });
  code = offered.code;
  const arrived = await message(web, "someone-else@example.test");
  await ok("POST", "/handoffs/redeem", agent, { receiptId: arrived, code });
  assert.equal(await conversationOf(arrived), source);
  await refused(call("POST", "/handoffs/redeem", agent, { receiptId: await message(web, "x@example.test"), code }), 409, /cannot be used/);
});
await check("S-026 the code itself is not stored", async () => {
  const [{ found }] = await sql("SELECT count(*)::int AS found FROM app.channel_handoff h WHERE to_jsonb(h)::text LIKE '%' || $1 || '%'", [code]);
  assert.equal(found, 0);
});
await check("S-027..S-029 a code is no use on the wrong channel, for an older message, or after it expires", async () => {
  const old = await message(web, "y@example.test");
  const made = await ok("POST", `/conversations/${source}/handoffs`, agent, { connectionId: web, hours: 1, reason: why });
  await refused(call("POST", "/handoffs/redeem", agent, { receiptId: await message(mail, "y@example.test"), code: made.code }), 409, /offered channel/);
  await refused(call("POST", "/handoffs/redeem", agent, { receiptId: old, code: made.code }), 409, /after the offer/);
  await admin.query("ALTER TABLE app.channel_handoff DISABLE TRIGGER guard");
  await sql("UPDATE app.channel_handoff SET expires_at = now() - interval '1 minute' WHERE id = $1", [made.id]);
  await admin.query("ALTER TABLE app.channel_handoff ENABLE TRIGGER guard");
  await refused(call("POST", "/handoffs/redeem", agent, { receiptId: await message(web, "y@example.test"), code: made.code }), 409, /expired/);
});
await check("S-030 a cancelled code cannot be used, and an offer cannot outlast 72 hours", async () => {
  const made = await ok("POST", `/conversations/${source}/handoffs`, agent, { connectionId: mail, hours: 1, reason: why });
  await ok("POST", `/handoffs/${made.id}/cancel`, agent, {});
  await refused(call("POST", "/handoffs/redeem", agent, { receiptId: await message(mail, "z@example.test"), code: made.code }), 409, /cannot be used/);
  await refused(call("POST", `/conversations/${source}/handoffs`, agent, { connectionId: mail, hours: 500, reason: why }), 409, /72 hours/);
});
await check("S-031 two redemptions of one code at once: exactly one wins", async () => {
  const made = await ok("POST", `/conversations/${source}/handoffs`, agent, { connectionId: web, hours: 1, reason: why });
  const [p, q] = [await message(web, "p@example.test"), await message(web, "q@example.test")];
  const got = await Promise.all([p, q].map((receiptId) => call("POST", "/handoffs/redeem", agent, { receiptId, code: made.code })));
  assert.deepEqual(got.map((g) => g.status).sort(), [200, 409]);
});

const held = await conversationOf(first);
await check("S-032 two people take a conversation at once: exactly one has it", async () => {
  const { conversation } = await ok("GET", `/conversations/${held}`, agent);
  const got = await Promise.all([agent, second].map((who) => call("POST", `/conversations/${held}/handling`, who, { human: true, epoch: conversation.epoch })));
  assert.deepEqual(got.map((g) => g.status).sort(), [200, 409]);
});
await check("S-033 another agent cannot release it, a supervisor can", async () => {
  const { conversation } = await ok("GET", `/conversations/${held}`, agent);
  const [holder, idle] = conversation.handler === agent ? [agent, second] : [second, agent];
  if (idle === second) await refused(call("POST", `/conversations/${held}/handling`, second, { human: false, epoch: conversation.epoch }), 403);
  await ok("POST", `/conversations/${held}/handling`, holder, { human: false, epoch: conversation.epoch });
});
await check("S-034 while a person holds it no agent run starts on it", async () => {
  const { conversation } = await ok("GET", `/conversations/${held}`, agent);
  await ok("POST", `/conversations/${held}/handling`, agent, { human: true, epoch: conversation.epoch });
  // a run is started by the system. The runtime's own guard needs a whole task behind it, so only this check is left on.
  const system = mintTenantToken({ tenantId: A, kid: "k1", key: KEY, now: Math.floor(Date.now() / 1000) });
  await admin.query("ALTER TABLE app.agent_run DISABLE TRIGGER USER; ALTER TABLE app.agent_run ENABLE TRIGGER y_yield");
  try {
    await assert.rejects(withTenant(app, system, (tx) => tx.query(
      "INSERT INTO app.agent_run (tenant_id, task_id, receipt_id, requested_by) VALUES (app.current_tenant(), $1, $2, $3)",
      [randomUUID(), first, agent])), /a person is handling/);
  } finally {
    await admin.query("ALTER TABLE app.agent_run ENABLE TRIGGER USER");
  }
});
await check("S-041 a newer offer replaces the older code", async () => {
  const older = await ok("POST", `/conversations/${source}/handoffs`, agent, { connectionId: mail, hours: 1, reason: why });
  await ok("POST", `/conversations/${source}/handoffs`, agent, { connectionId: mail, hours: 1, reason: why });
  await refused(call("POST", "/handoffs/redeem", agent, { receiptId: await message(mail, "n@example.test"), code: older.code }), 409, /cannot be used/);
});

await check("S-035 withdrawal is recorded, kept, and shown", async () => {
  await ok("POST", "/preferences", agent, { customerId: verified, channel: "email", status: "withdrawn", source: "said so on a call today" });
  await ok("POST", "/preferences", agent, { customerId: verified, channel: "any", status: "allowed", source: "general permission on file" });
  assert.equal((await sql("SELECT app.contact_withdrawn($1, 'email') AS w", [verified]))[0].w, true); // S-036 general permission lifts nothing
  assert.equal((await sql("SELECT app.contact_withdrawn($1, 'webhook') AS w", [verified]))[0].w, false);
  await assert.rejects(inTenant(agent, (tx) => tx.query("UPDATE app.contact_preference SET status = 'allowed'")), /permission denied/);
});

await check("S-042..S-044 a reply is refused after withdrawal or under another's takeover, and stopped at the moment of sending", async () => {
  // Only the continuity triggers are left on, so a reply can be written without a configured destination and approval.
  const only = "ALTER TABLE app.operation DISABLE TRIGGER USER; ALTER TABLE app.operation ENABLE TRIGGER y_contact; ALTER TABLE app.operation ENABLE TRIGGER y_contact_send";
  await sql("INSERT INTO ai.operation_type (operation) VALUES ('support.message_send') ON CONFLICT DO NOTHING").catch(() => {});
  await admin.query("ALTER TABLE app.support_case DISABLE TRIGGER ALL; ALTER TABLE app.case_interaction DISABLE TRIGGER ALL");
  async function caseFor(receiptId, reference) {
    const id = (await sql(
      "INSERT INTO app.support_case (tenant_id, number, reference, origin) VALUES ($1, $2, $3, 'message') RETURNING id", [A, ++n, reference]))[0].id;
    await sql("INSERT INTO app.case_interaction (tenant_id, receipt_id, case_id, how) VALUES ($1, $2, $3, 'intake')", [A, receiptId, id]);
    const [{ provider }] = await sql("SELECT provider_message_id AS provider FROM app.inbound_receipt WHERE id = $1", [receiptId]);
    return { caseReference: reference, inReplyTo: provider, message: "a reply" };
  }
  const byMail = await caseFor(across, "CASE-MAIL"), byWeb = await caseFor(first, "CASE-WEB");
  await admin.query("ALTER TABLE app.support_case ENABLE TRIGGER ALL; ALTER TABLE app.case_interaction ENABLE TRIGGER ALL");
  await admin.query(only);
  const digest = "0".repeat(64);
  const send = (who, payload, id = randomUUID()) => inTenant(who, (tx) => tx.query(
    `INSERT INTO app.operation (tenant_id, id, operation, payload, payload_sha256, endpoint_sha256, state, requested_by, request_reason, expires_at)
     VALUES (app.current_tenant(), $1, 'support.message_send', $2, $3, $3, 'approved', $4, 'asked for during the test', now() + interval '1 hour')`,
    [id, payload, digest, who]));
  try {
    await assert.rejects(send(agent, byMail), /withdrawn permission/);                                  // S-042 email is withdrawn
    const { conversation } = await ok("GET", `/conversations/${held}`, agent);
    assert.equal(conversation.handler, agent);
    await assert.rejects(send(second, byWeb), /somebody else is handling/);                             // S-043
    const queued = randomUUID();
    await send(agent, byWeb, queued);
    await ok("POST", "/preferences", agent, { customerId: verified, channel: "webhook", status: "withdrawn", source: "wrote in to say stop" });
    const system = mintTenantToken({ tenantId: A, kid: "k1", key: KEY, now: Math.floor(Date.now() / 1000) });
    await withTenant(app, system, (tx) => tx.query("UPDATE app.operation SET state = 'executing' WHERE id = $1", [queued]));
    const [row] = await sql("SELECT state, refusals FROM app.operation WHERE id = $1", [queued]);
    assert.deepEqual([row.state, row.refusals], ["denied", ["contact_withdrawn"]]);                     // S-044
  } finally {
    await admin.query("ALTER TABLE app.operation ENABLE TRIGGER USER");
  }
});
await check("S-037 another workspace sees and changes nothing", async () => {
  assert.equal((await ok("GET", "/conversations", stranger)).conversations.length, 0);
  await refused(call("GET", `/conversations/${held}`, stranger), 404);
  await refused(call("POST", `/conversations/${held}/handling`, stranger, { human: true, epoch: 0 }), 409);
  await refused(call("POST", `/conversations/${held}/handoffs`, stranger, { connectionId: other, hours: 1, reason: why }), 409);
  const made = await ok("POST", `/conversations/${source}/handoffs`, agent, { connectionId: web, hours: 1, reason: why });
  await refused(call("POST", "/handoffs/redeem", stranger, { receiptId: await message(other, "s@example.test", { tenant: B }), code: made.code }), 409, /cannot be used/);
  const seen = await inTenant(stranger, (tx) => tx.query("SELECT count(*)::int AS n FROM app.conversation WHERE tenant_id = $1", [A]));
  assert.equal(seen.rows[0].n, 0);
});
await check("S-038 a member without support permission reads and changes nothing through the routes", async () => {
  await refused(call("GET", "/conversations", member), 403);
  await refused(call("GET", `/conversations/${held}`, member), 403);
  await refused(call("POST", "/associate", member, {}), 403);
  await refused(call("POST", "/preferences", member, { customerId: verified, channel: "any", status: "allowed", source: "made up by a member" }), 403);
});
await check("S-039 erased content leaves the context marked incomplete", async () => {
  await admin.query("ALTER TABLE app.inbound_receipt DISABLE TRIGGER ALL");
  await sql("UPDATE app.inbound_receipt SET body = NULL WHERE id = $1", [again]);
  await admin.query("ALTER TABLE app.inbound_receipt ENABLE TRIGGER ALL");
  const context = await ok("GET", `/conversations/${held}`, agent);
  assert.equal(context.complete, false);
  assert.ok(context.messages.some((m) => m.erased));
});
await check("S-040 every decision left an event and evidence", async () => {
  const [{ d }] = await sql("SELECT count(*)::int AS d FROM app.continuity_decision");
  const [{ e }] = await sql("SELECT count(*)::int AS e FROM app.event WHERE type = 'conversation.message_associated'");
  const [{ l }] = await sql("SELECT count(*)::int AS l FROM ledger.intake WHERE producer = 'continuity.decision'");
  assert.deepEqual([e, l], [d, d]);
});

console.log(results.join("\n"));
server.close();
await Promise.all([admin.end(), app.end()]);
