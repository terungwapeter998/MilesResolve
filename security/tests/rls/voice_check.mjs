// Voice foundation checks. Run by run_voice_tests.py. usage: node voice_check.mjs <port>
// Fixtures are written by a superuser with triggers off; every behaviour under test then runs with triggers on, as the role
// that runs it in production. No call is placed: the provider is the simulator.
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";
import { withTenant } from "../../../libs/tenant-context/src/with-tenant.ts";
import { eraseCustomer, resolve } from "../../../modules/customer/api/index.ts";
import { TRANSITIONS, announce, chooseLanguage, createSimulator, handover, move, placeCall, receive, recordTurn, session,
  sessions, submitOperation, sweep, unannouncedTenants, voiceStats, environment, provision, provisionOne, providerConfigs,
  requestOperation, requestResource, resources, saveProviderConfig, setEnvironment, setProviderConfig,
  setResource } from "../../../modules/voice/api/index.ts";

const port = Number(process.argv[2]);
const KEY = Buffer.from(process.env.MR_TEST_KEY, "hex");
const [admin, app, ingress, maintenance] = ["postgres", "mr_app", "mr_ingress", "mr_maintenance"]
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
  catch (e) { failed++; console.log(`FAIL ${name}: ${e.stack?.split("\n").slice(0, 10).join(" | ")}`); }
}

// since 003 the application asks for a call through voice_request_call; these cases still exercise the function beneath it
await sql("GRANT EXECUTE ON FUNCTION app.voice_open_outbound(text, text, uuid, text) TO mr_app");
const operator = (await sql("INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id"))[0].id;
await seed(`INSERT INTO platform.voice_provider (code, category, adapter, capabilities, regions, state, changed_by, reason)
  VALUES ('simulator', 'telephony', 'simulator@1', '{}', '{ng-lagos-1}', 'enabled', $1, 'a provider for the tests')`, [operator]);

async function workspace(n, { enabled = true, max = 50 } = {}) {
  const id = randomUUID();
  await sql(`INSERT INTO platform.tenant (id, idempotency_key, display_name, jurisdiction, data_region)
    VALUES ($1, $2, $3, 'NG', 'ng-lagos-1')`, [id, `voice-${id}`, `voice-${n}`]);
  await sql("SELECT platform.transition_tenant($1, 'active', 'seed', 1)", [id]);
  const person = (await sql("INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id"))[0].id;
  const m = (await sql("INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ($1, $2, 'active') RETURNING id", [id, person]))[0].id;
  await sql("INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) VALUES ($1, $2, 'tenant_admin', $2)", [id, m]);
  const as = (work) => withTenant(app, token(id, person), work);
  await as((tx) => tx.query(`INSERT INTO app.identity_source (tenant_id, system, account, label, authoritative)
    VALUES (app.current_tenant(), 'provider', 'crm', 'crm', true)`));
  const phone = `+23480000000${String(n).padStart(2, "0")}`;
  await withTenant(app, token(id), (tx) => resolve(tx, { system: "provider", account: "crm", recordId: `r-${n}`,
    observedAt: new Date(), assertion: { externalId: `x-${n}`, phone } }));
  const customer = (await sql("SELECT id FROM app.customer_entity WHERE tenant_id = $1", [id]))[0].id;
  // the published voice settings of the workspace
  const config = randomUUID(), version = randomUUID();
  const policy = { inbound: true, outbound: true, timeZone: "Africa/Lagos", callingHours: { from: 0, to: 24 },
    defaultLanguage: "en", fallbackLanguages: ["en"], retentionDays: 30 };
  await seed(`INSERT INTO app.config_definition (tenant_id, id, kind, name, title, created_by)
    VALUES ($1, $2, 'voice_policy', 'voice', 'Voice', $3)`, [id, config, person]);
  await seed(`INSERT INTO app.config_version (tenant_id, id, config_id, version, state, schema_version, content, sha256, compiled,
    risk, note, created_by, edited_by) VALUES ($1, $2, $3, 1, 'submitted', 1, $4, 'x', $4, 2, 'for the tests', $5, '{}')`,
    [id, version, config, JSON.stringify(policy), person]);
  await seed(`INSERT INTO app.config_deployment (tenant_id, config_id, version_id, version, environment, action, sha256, risk, actor, reason)
    VALUES ($1, $2, $3, 1, 'production', 'publish', 'x', 2, $4, 'published by a fixture for the tests')`, [id, config, version, person]);
  if (enabled) {
    await seed(`INSERT INTO platform.voice_tenant (tenant_id, enabled, max_concurrent, changed_by, reason)
      VALUES ($1, true, $2, $3, 'enabled for the tests')`, [id, max, operator]);
  }
  const connection = (await seed(`INSERT INTO app.inbound_connection (tenant_id, channel, label, secret_ref)
    VALUES ($1, 'voice', 'phone line', 'voice/line') RETURNING id`, [id]))[0].id;
  // calls need an active environment (Phase 2); how one gets there is tested by its own cases
  await seed("INSERT INTO app.voice_environment (tenant_id, state, created_by) VALUES ($1, 'active', $2)", [id, person]);
  return { id, person, as, customer, phone, connection };
}

const a = await workspace(1), b = await workspace(2), off = await workspace(3, { enabled: false });
const sim = createSimulator();
const logged = [];
const deps = (space) => ({ inTenant: space.as, log: (event, fields) => logged.push({ event, ...fields }) });
const dial = (space, key) => placeCall(deps(space), sim, { requestKey: key, customerId: space.customer, endpoint: space.phone },
  AbortSignal.timeout(5000));
const secret = "v".repeat(40);
const deliver = (ref, type, sequence, space = a) => {
  const e = sim.event(secret, ref, type, sequence);
  return receive(ingress, space.connection, "simulator",{ secrets: [secret], headers: e.headers, body: e.body, now: Math.floor(Date.now() / 1000) });
};
const refuses = (promise, why) => assert.rejects(promise, why);

await check("the module and the database agree on the lifecycle", async () => {
  const rows = await sql("SELECT from_state || '>' || to_state AS t FROM platform.voice_transition ORDER BY 1");
  const code = Object.entries(TRANSITIONS).flatMap(([f, ts]) => ts.map((t) => `${f}>${t}`)).sort();
  assert.deepEqual(rows.map((r) => r.t).sort(), code);
});

await check("voice is off until a workspace is enabled", async () => {
  await refuses(dial(off, "request-off-1"), /voice_not_enabled/);
});

let call;
await check("one request key places one call, however often it is asked", async () => {
  const first = await dial(a, "request-a-0001"), again = await dial(a, "request-a-0001");
  assert.equal(first.id, again.id);
  assert.equal(sim.calls().length, 1);
  assert.equal(first.state, "initializing");
  assert.ok(first.providerRef);
  call = first;
  await refuses(a.as((tx) => tx.query("SELECT app.voice_open_outbound('request-a-0001', 'simulator', $1, '+2348099999999')",
    [a.customer])), /used for something else/);
});

await check("ten requests at once with one key place one call", async () => {
  const before = sim.calls().length;
  const results = await Promise.allSettled(Array.from({ length: 10 }, () => dial(a, "request-a-race")));
  assert.ok(results.some((r) => r.status === "fulfilled"));
  assert.equal(sim.calls().length, before + 1);
});

await check("a number that is not the customer's cannot be dialled", async () => {
  await refuses(a.as((tx) => tx.query("SELECT app.voice_open_outbound('request-a-0002', 'simulator', $1, $2)", [a.customer, b.phone])),
    /unknown_number/);
});

await check("a lost answer leaves the call unknown, and it is not dialled again", async () => {
  sim.failNext("timeout");
  const before = sim.calls().length;
  const s = await dial(a, "request-a-lost");
  assert.equal(s.state, "unknown");
  assert.equal((await dial(a, "request-a-lost")).state, "unknown");
  assert.equal(sim.calls().length, before + 1);
  await refuses(a.as((tx) => move(tx, s.id, s.version, "completed", "ok")), /say how you know/);
  await a.as((tx) => move(tx, s.id, s.version, "failed", "the carrier log shows it never rang"));
  assert.equal((await a.as((tx) => session(tx, s.id))).endReason, "reconciled");
});

await check("a call whose dial answer was lost is found by the key the provider echoes", async () => {
  sim.failNext("connection_lost");
  const s = await dial(a, "request-a-found");
  assert.equal(s.state, "unknown");
  const placed = sim.calls().at(-1);
  assert.equal(await deliver(placed.providerRef, "answered", 1), "applied");
  const found = await a.as((tx) => session(tx, s.id));
  assert.deepEqual([found.state, found.providerRef], ["connected", placed.providerRef]);
});

await check("a call that ended before it was reported ringing stays ended", async () => {
  const s = await dial(a, "request-a-early");
  assert.equal(await deliver(s.providerRef, "ended", 5), "applied");
  assert.equal(await deliver(s.providerRef, "ringing", 2), "stale");
  assert.equal((await a.as((tx) => session(tx, s.id))).state, "completed");
});

await check("a person cannot say a call connected or completed", async () => {
  const s = await dial(a, "request-a-hand");
  await refuses(a.as((tx) => move(tx, s.id, s.version, "connected", null)), /only the provider/);
  await refuses(a.as((tx) => move(tx, s.id, null, "cancelled", "no version")), /moved on/);
});

await check("provider events are applied once; late, repeated and forged ones change nothing", async () => {
  assert.equal(await deliver(call.providerRef, "answered", 2), "applied");
  assert.equal(await deliver(call.providerRef, "ringing", 1), "stale");
  assert.equal(await deliver(call.providerRef, "media_started", 3), "applied");
  const e = sim.event(secret, call.providerRef, "failed", 9);
  const now = Math.floor(Date.now() / 1000);
  assert.equal(await receive(ingress, a.connection, "simulator", { secrets: ["w".repeat(40)], headers: e.headers, body: e.body, now }), "bad_signature");
  assert.equal(await receive(ingress, a.connection, "simulator", { secrets: [secret], headers: e.headers, body: e.body, now: now + 3600 }), "expired");
  const body = Buffer.from(e.body.toString().replace("failed", "ended "));
  assert.equal(await receive(ingress, a.connection, "simulator", { secrets: [secret], headers: e.headers, body, now }), "bad_signature");
  assert.equal((await a.as((tx) => session(tx, call.id))).state, "active");
  const once = sim.event(secret, call.providerRef, "media_lost", 4);
  const send = () => receive(ingress, a.connection, "simulator", { secrets: [secret], headers: once.headers, body: once.body, now });
  assert.equal(await send(), "applied");
  assert.equal(await send(), "duplicate");
  assert.equal(await deliver("no-such-call", "answered", 1), "unknown_session");
});

await check("one workspace's connection cannot move another's call, however well signed", async () => {
  const before = (await a.as((tx) => session(tx, call.id))).state;
  assert.equal(await deliver(call.providerRef, "failed", 50, b), "unknown_session");
  assert.equal((await a.as((tx) => session(tx, call.id))).state, before);
  await refuses(deliver(call.providerRef, "failed", 51, { connection: randomUUID() }), /no such connection/);
});

await check("turns are metadata only, and no turn is recorded on a call that is not connected", async () => {
  await a.as((tx) => move(tx, call.id, 5, "active", null).catch(() => {}));
  await deliver(call.providerRef, "media_resumed", 5);
  assert.equal(await a.as((tx) => recordTurn(tx, call.id, { speaker: "customer", language: "yo" })), 1);
  const columns = (await sql("SELECT attname FROM pg_attribute WHERE attrelid = 'app.voice_turn'::regclass AND attnum > 0")).map((r) => r.attname);
  assert.ok(!columns.some((c) => /text|content|transcript|audio/.test(c)), columns.join());
});

await check("a language is selected only when heard, spoken, conversed and screened for safety are all qualified", async () => {
  const evidence = [{ source: "explicit_request", language: "yo", at: new Date().toISOString() }];
  const qualify = (facet) => seed(`INSERT INTO platform.voice_language (language, provider, model_version, facet, status, evidence, decided_by)
    VALUES ('yo', 'simulator', 'm1', $1, 'qualified', 'measured by the tests, not a real result', $2)`, [facet, operator]);
  for (const facet of ["speech_to_text", "text_to_speech", "conversation"]) await qualify(facet);
  assert.equal((await a.as((tx) => chooseLanguage(tx, call.id, evidence))).outcome, "human");
  await refuses(a.as((tx) => tx.query(`SELECT app.voice_record_language($1, 'yo', 'selected', 'explicit_request', '[]', 'customer_asked', NULL)`,
    [call.id])), /not qualified/);
  await qualify("safety");
  assert.equal((await a.as((tx) => chooseLanguage(tx, call.id, evidence))).outcome, "selected");
  await refuses(seed(`INSERT INTO platform.voice_language (language, provider, model_version, facet, status, decided_by)
    VALUES ('en', 'simulator', 'm1', 'safety', 'qualified', $1)`, [operator]), /check constraint/);
});

await check("a call cannot start a refund or an account change: nothing can verify a caller yet", async () => {
  const operation = (await seed(`SELECT gen_random_uuid() AS id`))[0].id;
  await refuses(a.as((tx) => submitOperation(tx, call.id, async () => ({ id: operation }))), /no such session or operation/);
  await refuses(seed("UPDATE app.voice_session SET assurance = 'verified' WHERE id = $1", [call.id]), /check constraint/);
  await refuses(seed("UPDATE app.voice_session SET recording = 'on' WHERE id = $1", [call.id]), /check constraint/);
});

await check("a handover is asked for once and completed by whoever accepted it", async () => {
  const first = await a.as((tx) => handover(tx, call.id, "request", "customer_asked"));
  assert.equal(await a.as((tx) => handover(tx, call.id, "request", "customer_asked")), first);
  await refuses(a.as((tx) => handover(tx, call.id, "complete", "resolved")), /cannot complete/);
  await a.as((tx) => handover(tx, call.id, "accept", "available"));
  await a.as((tx) => handover(tx, call.id, "complete", "resolved"));
});

await check("an inbound call takes its workspace from the connection, and its number identifies no one", async () => {
  const open = (conn, ref) => ingress.query("SELECT app.voice_open_inbound($1, 'simulator', $2, '+2348011111111') AS id", [conn, ref]);
  const first = (await open(b.connection, "inbound-ref-1")).rows[0].id;
  assert.equal((await open(b.connection, "inbound-ref-1")).rows[0].id, first);
  const s = await b.as((tx) => session(tx, first));
  assert.deepEqual([s.direction, s.assurance, s.customerId], ["inbound", "none", null]);
  await refuses(open(off.connection, "inbound-ref-2"), /voice_not_enabled/);
  await refuses(open(randomUUID(), "inbound-ref-3"), /no such connection/);
});

await check("one workspace sees and moves nothing of another", async () => {
  for (const t of ["voice_session", "voice_provider_event", "voice_turn", "voice_language_decision", "voice_handover"]) {
    const [r] = await b.as(async (tx) => (await tx.query(`SELECT count(*) FILTER (WHERE tenant_id <> app.current_tenant())::int AS other FROM app.${t}`)).rows);
    assert.equal(r.other, 0, t);
  }
  await refuses(b.as((tx) => session(tx, call.id)), /no such session/);
  await refuses(b.as((tx) => move(tx, call.id, 1, "terminating", null)), /no such session/);
  await refuses(b.as((tx) => recordTurn(tx, call.id, { speaker: "agent" })), /no such session/);
  await refuses(b.as((tx) => handover(tx, call.id, "request", "customer_asked")), /no such open session/);
  await refuses(b.as((tx) => tx.query("SELECT app.voice_open_outbound('request-b-cross', 'simulator', $1, $2)", [a.customer, a.phone])),
    /no such customer/);
});

await check("no one writes a voice table directly, and a missing or forged token reads nothing", async () => {
  await refuses(a.as((tx) => tx.query("UPDATE app.voice_session SET state = 'completed' WHERE id = $1", [call.id])), /permission denied/);
  await refuses(a.as((tx) => tx.query("INSERT INTO app.voice_turn (tenant_id, session_id, seq, speaker) VALUES ($1, $2, 9, 'agent')",
    [a.id, call.id])), /permission denied/);
  await refuses(app.query("SELECT * FROM app.voice_session"));
  const forged = mintTenantToken({ tenantId: a.id, kid: "k1", key: Buffer.alloc(32), now: Math.floor(Date.now() / 1000) });
  await refuses(withTenant(app, forged, (tx) => sessions(tx)));
});

await check("withdrawal and restriction stop an outgoing call", async () => {
  await b.as((tx) => tx.query(`INSERT INTO app.contact_preference (tenant_id, customer_id, channel, status, source, recorded_by)
    VALUES (app.current_tenant(), $1, 'voice', 'withdrawn', 'asked by the customer on 2 January', app.current_principal())`, [b.customer]));
  await refuses(dial(b, "request-b-withdrawn"), /contact_withdrawn/);
});

await check("a workspace's share of calls is not exceeded by asking all at once, and a suspension holds", async () => {
  const c = await workspace(4, { max: 1 });
  const results = await Promise.allSettled([dial(c, "request-c-0001"), dial(c, "request-c-0002"), dial(c, "request-c-0003")]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1, JSON.stringify(results.map((r) => r.reason?.message)));
  await sql("UPDATE platform.voice_tenant SET suspended = true WHERE tenant_id = $1", [c.id]);
  await refuses(dial(c, "request-c-0004"), /voice_suspended/);
});

await check("operator functions need an authenticated operator", async () => {
  await refuses(sql("SELECT platform.voice_enable($1, $2, true, 5, false, 'no session was opened')", [operator, off.id]));
});

await check("silence becomes unknown, never failed", async () => {
  await seed("UPDATE app.voice_session SET progressed_at = now() - interval '5 hours' WHERE id = $1", [call.id]);
  assert.ok(await sweep(maintenance) >= 1);
  assert.equal((await a.as((tx) => session(tx, call.id))).state, "unknown");
});

await check("the end of a connected call is metered once and announced without numbers", async () => {
  assert.equal(await deliver(call.providerRef, "ended", 20), "applied");
  const used = await sql("SELECT quantity::int AS q FROM app.usage_event WHERE tenant_id = $1 AND meter = 'voice_sessions'", [a.id]);
  assert.deepEqual(used, [{ q: 1 }]);
  assert.ok((await unannouncedTenants(maintenance)).includes(a.id));
  assert.ok(await a.as((tx) => announce(tx)) > 0);
  assert.equal(await a.as((tx) => announce(tx)), 0);
  const events = await sql("SELECT data FROM app.event WHERE tenant_id = $1 AND type = 'voice.session_changed'", [a.id]);
  assert.ok(events.length > 0);
  assert.ok(!JSON.stringify(events).includes(a.phone));
  assert.ok((await voiceStats(maintenance)).length > 0);
});

await check("lifecycle, language and handover are captured as evidence, without the number", async () => {
  const rows = await sql("SELECT producer, payload FROM ledger.intake WHERE tenant_id = $1 AND producer LIKE 'voice.%'", [a.id]);
  for (const p of ["voice.opened", "voice.state", "voice.language", "voice.handover"]) assert.ok(rows.some((r) => r.producer === p), p);
  assert.ok(!rows.some((r) => r.payload.includes(a.phone)));
});

await check("erasing a customer removes their number from their calls", async () => {
  await a.as((tx) => eraseCustomer(tx, a.customer, "the customer asked for their data to be erased"));
  const [left] = await sql("SELECT count(*)::int AS n FROM app.voice_session WHERE tenant_id = $1 AND endpoint IS NOT NULL", [a.id]);
  assert.equal(left.n, 0);
});

// ---- provisioning (Phase 2) ------------------------------------------------------------------------------------------------
const system = (space) => (work) => withTenant(app, token(space.id), work);
// a provider for resources that holds them in memory and can lose the answer to a create
const made = new Map();
let loseAnswer = false;
const resourceProvider = {
  code: "simulator",
  checkCredential: async () => "valid",
  create: async ({ idempotencyKey }) => {
    const externalRef = made.get(idempotencyKey) ?? `res-${made.size + 1}-${idempotencyKey.slice(-8)}`;
    made.set(idempotencyKey, externalRef);
    if (loseAnswer) { loseAnswer = false; throw new Error("answer lost"); }
    return { externalRef };
  },
  find: async (key) => (made.has(key) ? { externalRef: made.get(key) } : null),
  inspect: async (ref) => ([...made.values()].includes(ref) ? "present" : "absent"),
  release: async (ref) => { for (const [k, v] of made) if (v === ref) made.delete(k); },
};
const work = (space) => provisionOne({ inTenant: system(space), log: (event, fields) => logged.push({ event, ...fields }),
  providers: new Map([["simulator", resourceProvider]]), secrets: async () => ["s".repeat(40)] });
const d = await workspace(5);
await seed("DELETE FROM app.voice_environment WHERE tenant_id = $1", [d.id]);

await check("an environment is provisioned once, and is not active until it has what it needs", async () => {
  await refuses(dial(d, "request-d-early"), /environment_not_active/);
  const first = await d.as((tx) => provision(tx, "provision-d-1"));
  assert.equal(await d.as((tx) => provision(tx, "provision-d-1")), first);
  await refuses(d.as((tx) => provision(tx, "provision-d-2")), /already provisioning/);
  assert.equal(await work(d), true);
  const env = await d.as((tx) => environment(tx));
  assert.equal(env.state, "ready");
  await refuses(d.as((tx) => setEnvironment(tx, env.version, "active", null)), /provider_not_configured/);
});

await check("a workspace can name only its own secrets, and no one reads the name back", async () => {
  const save = (ref) => d.as((tx) => saveProviderConfig(tx, { provider: "simulator", region: "ng-lagos-1", credentialRef: ref, expiresAt: null }));
  await refuses(save(`${a.id}/voice.simulator.key`), /check constraint/);
  await save(`${d.id}/voice.simulator.key`);
  await refuses(d.as((tx) => tx.query("SELECT credential_ref FROM app.voice_provider_config")), /permission denied/);
});

await check("a person cannot report what a provider said", async () => {
  await refuses(d.as((tx) => tx.query("SELECT * FROM app.voice_claim()")), /only the platform/);
});

await check("a lost answer to a create is resolved by looking, never by creating again", async () => {
  const [config] = await d.as((tx) => providerConfigs(tx));
  await d.as((tx) => requestOperation(tx, "check-d-1", "check_provider", config.id));
  await work(d);
  const [checked] = await d.as((tx) => providerConfigs(tx));
  assert.equal(checked.state, "valid");
  await d.as((tx) => setProviderConfig(tx, checked.id, checked.version, "active"));
  loseAnswer = true;
  await d.as((tx) => requestResource(tx, "resource-d-1", { type: "telephone_number", ownership: "provider_managed",
    configId: checked.id, externalRef: null }));
  await work(d);
  await seed("UPDATE app.voice_provisioning SET next_attempt_at = now() WHERE tenant_id = $1", [d.id]);
  await work(d);
  assert.equal(made.size, 1);
  const [resource] = await d.as((tx) => resources(tx));
  assert.equal(resource.state, "validated");
  await d.as((tx) => setResource(tx, resource.id, resource.version, "active"));
  const env = await d.as((tx) => environment(tx));
  await d.as((tx) => setEnvironment(tx, env.version, "active", null));
});

await check("one workspace sees and changes nothing of another's provisioning", async () => {
  const [resource] = await d.as((tx) => resources(tx));
  assert.equal((await b.as((tx) => resources(tx))).length, 0);
  await refuses(b.as((tx) => setResource(tx, resource.id, resource.version, "suspended")), /no such resource/);
  await refuses(b.as((tx) => requestOperation(tx, "cross-b-1", "revoke_resource", resource.id)), /no such resource/);
});

await check("an environment is not removed while it still holds resources", async () => {
  await refuses(d.as((tx) => requestOperation(tx, "deprovision-d-1", "deprovision", null)), /resources_remain/);
});

await Promise.all([admin, app, ingress, maintenance].map((p) => p.end()));
process.exit(failed ? 1 : 0);
