// Ingestion and delivery against the REAL database: the real HTTP handler and relay, pg over TCP, the real login roles.
// Run by run_event_tests.py. usage: node events_check.mjs <port> [crash <event id> | after-restart]
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";
import { PermanentError } from "../../../libs/events/src/retry.ts";
import { relayOnce } from "../../../libs/events/src/relay.ts";
import { createIngestHandler, ingest, purgeExpiredContent, signWebhook } from "../../../modules/interaction/api/index.ts";

const [port, mode, modeArg] = [Number(process.argv[2]), process.argv[3], process.argv[4]];
const KEY = Buffer.from(process.env.MR_TEST_KEY, "hex"); // the synthetic key run_event_tests.py loaded
const A = "aaaaaaaa-0000-0000-0000-000000000000", B = "bbbbbbbb-0000-0000-0000-000000000000";
const SECRETS = { "hooks/a": ["a".repeat(32)], "hooks/b": ["b".repeat(32)], "hooks/a2": ["n".repeat(32), "a".repeat(32)] };
const pool = (user) => new pg.Pool({ host: "127.0.0.1", port, database: "mr", user, max: 12 });
const [admin, ingressPool, appPool, relayPool, platform, maintenance] =
  ["postgres", "mr_ingress", "mr_app", "mr_relay", "mr_platform", "mr_maintenance"].map(pool);
const sql = async (p, text, v) => (await p.query(text, v)).rows;
const count = async (from, v) => Number((await sql(admin, `SELECT count(*) AS n FROM ${from}`, v))[0].n);
const mintToken = (tenantId) => mintTenantToken({ tenantId, kid: "k1", key: KEY, now: Math.floor(Date.now() / 1000) });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// An operator as Phase 6 makes one: a principal, the platform role, and a session whose secret only the operator holds.
async function signIn({ role = true, assurance = "mfa" } = {}) {
  const id = (await sql(admin, "INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id"))[0].id;
  if (role) await sql(admin, "INSERT INTO identity.platform_role (principal_id, role) VALUES ($1, 'operator')", [id]);
  const secret = randomBytes(32).toString("base64url");
  const session = (await sql(admin, `INSERT INTO identity.session (principal_id, assurance, absolute_expires_at, idle_seconds, current_hash)
    VALUES ($1, $2, now() + interval '1 hour', 900, $3) RETURNING id`, [id, assurance, createHash("sha256").update(secret).digest("hex")]))[0].id;
  return { id, session, secret };
}
async function as(who, text, values) {
  const client = await platform.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('platform.session_id', $1, true), set_config('platform.session_secret', $2, true)",
      [who.session, who.secret]);
    const result = await client.query(text, values);
    await client.query("COMMIT");
    return result.rows;
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
}

// The consumer's effect is one row in a fixture table, so a doubled effect is visible as two rows.
const effect = (tx, e) => tx.query("INSERT INTO app.customer (tenant_id, id, email) VALUES (app.current_tenant(), gen_random_uuid(), $1)",
  [`${e.id}:${randomUUID()}`]);
const effects = (id) => count("app.customer WHERE email LIKE $1 || ':%'", [id]);
const consumer = (handle = (e, tx) => effect(tx, e), name = "test.recorder", accepts = { "interaction.received": [1] }) =>
  ({ name, accepts, handle });
const relay = (over = {}) => relayOnce({ relayPool, appPool, mintToken, consumers: [consumer()], batch: 100, perTenant: 100,
  backoff: { baseSeconds: 1, maxSeconds: 1 }, ...over });
const delivery = async (eventId, name = "test.recorder") =>
  (await sql(admin, "SELECT * FROM app.event_delivery WHERE event_id = $1 AND consumer = $2", [eventId, name]))[0];
const due = () => sql(admin, "UPDATE app.event_delivery SET available_at = now() WHERE state = 'pending'");

if (mode === "crash") {
  // a worker that dies in the middle of its handler, after making its change and before committing
  await relay({ leaseSeconds: 1, consumers: [consumer(async (e, tx) => { await effect(tx, e); if (e.id === modeArg) process.exit(9); })] });
  process.exit(0);
}

const connect = async (tenant, ref, max = 600) => (await sql(platform,
  "INSERT INTO app.inbound_connection (tenant_id, label, secret_ref, max_per_minute) VALUES ($1, 'test', $2, $3) RETURNING id",
  [tenant, ref, max]))[0].id;

const server = createServer(createIngestHandler({
  ingest: (r) => ingest({ ingressPool, mintToken, secrets: async (ref) => SECRETS[ref] ?? [] }, r) }));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/ingest/v1/webhooks/`;

async function send(connectionId, { secret = SECRETS["hooks/a"][0], id = `msg-${randomUUID()}`, body = '{"text":"hi"}', at, headers = {} } = {}) {
  const bytes = Buffer.from(body);
  const signed = signWebhook({ secret, messageId: id, timestamp: at ?? Math.floor(Date.now() / 1000), body: bytes });
  const res = await fetch(url + connectionId, { method: "POST", body: bytes, headers: { "content-type": "application/json", ...signed, ...headers } });
  return { status: res.status, ...(await res.json()), id };
}
const eventOf = async (receiptId) => (await sql(admin, "SELECT * FROM app.event WHERE aggregate_id = $1", [receiptId]))[0];
const fresh = async (conn, opts) => {
  const r = await send(conn, opts);
  assert.equal(r.status, 202, JSON.stringify(r));
  return (await eventOf(r.receiptId)).id;
};
const drain = async () => { await due(); await relay(); };

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.stack?.split("\n").slice(0, 4).join(" | ")}`); }
}

if (mode === "after-restart") {
  await check("work recorded before a database restart is delivered after it", async () => {
    const pending = await sql(admin, "SELECT event_id FROM app.event_delivery WHERE state = 'pending' AND consumer = 'test.recorder'");
    assert.ok(pending.length >= 3);
    await drain();
    for (const { event_id } of pending) assert.equal(await effects(event_id), 1);
  });
} else {
  const a = await connect(A, "hooks/a"), b = await connect(B, "hooks/b");

  await check("a signed webhook is stored byte for byte with its event and delivery before 202", async () => {
    const body = '{ "text" : "héllo"  }';
    const r = await send(a, { body });
    assert.equal(r.status, 202);
    const [receipt] = await sql(admin, "SELECT * FROM app.inbound_receipt WHERE id = $1", [r.receiptId]);
    assert.equal(receipt.body.toString("utf8"), body);
    assert.equal(receipt.tenant_id, A);
    const event = await eventOf(r.receiptId);
    assert.deepEqual([event.tenant_id, event.type, event.producer, event.category], [A, "interaction.received", "BC-03", "interaction"]);
    assert.equal(event.correlation_id, receipt.correlation_id);
    assert.ok(!JSON.stringify(event.data).includes("llo"), "content is in the event");
    assert.equal((await delivery(event.id)).state, "pending");
  });

  await check("a redelivery answers 200 with the same receipt; the same id with other content is a conflict", async () => {
    const first = await send(a);
    const again = await send(a, { id: first.id });
    assert.deepEqual([again.status, again.receiptId], [200, first.receiptId]);
    assert.equal((await send(a, { id: first.id, body: '{"text":"other"}' })).status, 409);
    assert.equal(await count("app.inbound_receipt WHERE provider_message_id = $1", [first.id]), 1);
    assert.equal(await count("app.event WHERE aggregate_id = $1", [first.receiptId]), 1);
  });

  await check("ten simultaneous copies make one receipt, one event, one delivery", async () => {
    const id = `msg-${randomUUID()}`;
    const all = await Promise.all(Array.from({ length: 10 }, () => send(a, { id })));
    assert.deepEqual(all.map((r) => r.status).sort(), [...Array(9).fill(200), 202], JSON.stringify(all.map((r) => r.status)));
    assert.equal(new Set(all.map((r) => r.receiptId)).size, 1);
    assert.equal(await count("app.event WHERE aggregate_id = $1", [all[0].receiptId]), 1);
  });

  await check("forged, borrowed, stale and unknown requests are refused and leave nothing behind", async () => {
    const before = await count("app.inbound_receipt");
    for (const r of [
      await send(a, { secret: "z".repeat(32) }),
      await send(a, { secret: SECRETS["hooks/b"][0] }), // tenant B's secret on tenant A's endpoint
      await send(a, { at: Math.floor(Date.now() / 1000) - 3600 }),
      await send(randomUUID()),
    ]) assert.deepEqual([r.status, r.result], [401, "unauthenticated"]);
    assert.equal(await count("app.inbound_receipt"), before);
  });

  await check("a tenant named in the body or a header changes nothing: the verified connection decides", async () => {
    const r = await send(a, { body: JSON.stringify({ tenantId: B, tenant_id: B }), headers: { "x-tenant-id": B } });
    assert.equal(r.status, 202);
    assert.equal((await eventOf(r.receiptId)).tenant_id, A);
  });

  await check("a rotating connection accepts the previous secret; a revoked one accepts nothing", async () => {
    const conn = await connect(A, "hooks/a2");
    assert.equal((await send(conn)).status, 202);
    await sql(platform, "UPDATE app.inbound_connection SET state = 'revoked' WHERE id = $1", [conn]);
    assert.equal((await send(conn)).status, 401);
    await assert.rejects(sql(admin, "UPDATE app.inbound_connection SET state = 'active' WHERE id = $1", [conn]), /revoked is final/);
  });

  await check("an unreadable body is stored as quarantined and publishes nothing", async () => {
    const events = await count("app.event");
    for (const body of ["{not json", "[1,2]", "null"]) {
      const r = await send(a, { body });
      assert.deepEqual([r.status, r.result], [202, "quarantined"]);
    }
    assert.equal(await count("app.event"), events);
  });

  await check("over its rate a connection gets 429, while redeliveries are still answered", async () => {
    const conn = await connect(B, "hooks/b", 2);
    const opts = { secret: SECRETS["hooks/b"][0] };
    const first = await send(conn, opts);
    await send(conn, opts);
    assert.equal((await send(conn, opts)).status, 429);
    assert.equal((await send(conn, { ...opts, id: first.id })).status, 200);
  });

  await check("if the event cannot be written the receipt is not kept and the sender gets 503", async () => {
    await sql(admin, `CREATE FUNCTION public.break_events() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''broken''; END';
                      CREATE TRIGGER zz_break BEFORE INSERT ON app.event FOR EACH ROW EXECUTE FUNCTION public.break_events()`);
    try {
      const r = await send(a);
      assert.equal(r.status, 503);
      assert.equal(await count("app.inbound_receipt WHERE provider_message_id = $1", [r.id]), 0);
    } finally {
      await sql(admin, "DROP TRIGGER zz_break ON app.event; DROP FUNCTION public.break_events()");
    }
  });

  await drain();

  await check("a delivery takes effect once and is not offered again", async () => {
    const id = await fresh(a);
    const first = await relay();
    assert.deepEqual([first.claimed, first.processed], [1, 1]);
    assert.equal((await relay()).claimed, 0);
    assert.equal(await effects(id), 1);
    assert.equal((await delivery(id)).state, "processed");
  });

  await check("two relays draining thirty events together handle each exactly once", async () => {
    const ids = [];
    for (let i = 0; i < 30; i++) ids.push(await fresh(a));
    const [x, y] = await Promise.all([relay({ batch: 20 }), relay({ batch: 20 })]);
    await drain();
    assert.ok(x.processed + y.processed <= 30);
    for (const id of ids) assert.equal(await effects(id), 1);
  });

  await check("a transient failure undoes the handler's change, is retried later and records only a code", async () => {
    const id = await fresh(a);
    const r = await relay({ consumers: [consumer(async (e, tx) => { await effect(tx, e); throw new Error("jane@example.com timed out"); })] });
    assert.equal(r.retried, 1);
    assert.equal(await effects(id), 0, "the failed attempt's change survived");
    const d = await delivery(id);
    assert.deepEqual([d.state, d.attempts, d.last_error], ["pending", 1, "handler_error"]);
    assert.ok(d.available_at > new Date(), "retried without delay");
    assert.ok(d.first_failed_at && d.last_failed_at);
    await drain();
    assert.equal(await effects(id), 1);
  });

  await check("a poison event is parked at the attempt limit; a permanent failure and an unknown version at once", async () => {
    const poison = await fresh(a);
    const boom = consumer(async () => { throw new Error("always"); });
    for (let i = 0; i < 3; i++) { await due(); await relay({ consumers: [boom], maxAttempts: 3 }); }
    assert.deepEqual([(await delivery(poison)).state, (await delivery(poison)).attempts], ["parked", 3]);
    const permanent = await fresh(a);
    await relay({ consumers: [consumer(async () => { throw new PermanentError("unknown_customer"); })] });
    assert.deepEqual([(await delivery(permanent)).state, (await delivery(permanent)).last_error], ["parked", "unknown_customer"]);
    const version = await fresh(a);
    await relay({ consumers: [consumer(undefined, "test.recorder", { "interaction.received": [2] })] });
    assert.equal((await delivery(version)).last_error, "unsupported_version");
    await drain();
    for (const id of [poison, permanent, version]) assert.equal(await effects(id), 0, "a parked delivery ran");
  });

  await check("a worker killed mid-handler leaves no effect; another finishes the work once", async () => {
    const id = await fresh(a);
    assert.throws(() => execFileSync("node", [fileURLToPath(import.meta.url), String(port), "crash", id], { stdio: "pipe" }),
      (e) => e.status === 9);
    assert.equal(await effects(id), 0);
    assert.deepEqual([(await delivery(id)).state, (await delivery(id)).attempts], ["pending", 1]);
    assert.equal((await relay()).claimed, 0, "claimed again before the lease ran out");
    await sleep(1200);
    await relay();
    assert.equal(await effects(id), 1);
  });

  await check("an event that kills its worker every time is parked, not looped for ever", async () => {
    const id = await fresh(a);
    await sql(admin, "UPDATE app.event_delivery SET attempts = 3 WHERE event_id = $1", [id]); // three workers already died
    const r = await relay({ maxAttempts: 3 });
    assert.equal(r.parked, 1);
    assert.equal((await delivery(id)).last_error, "attempts_exhausted");
    assert.equal(await effects(id), 0);
  });

  await check("a slow handler that outlives its lease is not run a second time", async () => {
    const id = await fresh(a);
    const slow = relay({ leaseSeconds: 1, consumers: [consumer(async (e, tx) => { await effect(tx, e); await sleep(2000); })] });
    await sleep(1400);
    assert.equal((await relay()).claimed, 0);
    assert.equal((await slow).processed, 1);
    assert.equal(await effects(id), 1);
  });

  await check("a suspended tenant's work waits, costs no attempts, and runs after reactivation", async () => {
    const id = await fresh(b, { secret: SECRETS["hooks/b"][0] });
    const move = async (to, version) => sql(platform, "SELECT platform.transition_tenant($1, $2, 'test', $3)", [B, to, version]);
    await move("suspended", 2);
    assert.equal((await relay()).claimed, 0);
    assert.equal((await delivery(id)).attempts, 0);
    assert.equal((await send(b, { secret: SECRETS["hooks/b"][0] })).status, 503);
    await move("active", 3);
    await relay();
    assert.equal(await effects(id), 1);
  });

  await check("one tenant's backlog does not shut another out of a batch", async () => {
    for (let i = 0; i < 20; i++) await fresh(a);
    const mine = [await fresh(b, { secret: SECRETS["hooks/b"][0] }), await fresh(b, { secret: SECRETS["hooks/b"][0] })];
    const r = await relay({ batch: 8, perTenant: 5 });
    assert.equal(r.processed, 7, "five from the busy tenant and both from the quiet one");
    for (const id of mine) assert.equal(await effects(id), 1);
    await drain();
  });

  const publishRaw = async (aggregate, version, causation = null, tenant = A) => {
    const client = await ingressPool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('app.tenant_token', $1, true)", [mintToken(tenant)]);
      const r = await client.query(`INSERT INTO app.event (tenant_id, type, version, aggregate_type, aggregate_id, aggregate_version,
          correlation_id, causation_id, occurred_at, data) VALUES ($1, 'interaction.received', 1, 'inbound_receipt', $2, $3, $2, $4, now(), $5)
          RETURNING id`, [tenant, aggregate, version, causation,
        { receiptId: aggregate, connectionId: aggregate, channel: "webhook", bodySha256: "0".repeat(64) }]);
      await client.query("COMMIT");
      return r.rows[0].id;
    } catch (e) {
      await client.query("ROLLBACK");
      throw e;
    } finally {
      client.release();
    }
  };

  await check("an ordered consumer sees one aggregate in order: a waiting event holds back the next", async () => {
    const aggregate = randomUUID();
    const first = await publishRaw(aggregate, 1), second = await publishRaw(aggregate, 2);
    const seen = [];
    let fail = true;
    const ordered = consumer(async (e) => {
      if (e.aggregate.id !== aggregate) return;
      if (fail) { fail = false; throw new Error("once"); }
      seen.push(e.aggregate.version);
    }, "test.ordered");
    await relay({ consumers: [ordered] });
    await sleep(100);
    await relay({ consumers: [ordered] });
    assert.deepEqual(seen, []);
    assert.equal((await delivery(second, "test.ordered")).attempts, 0);
    await due();
    await relay({ consumers: [ordered] });
    await relay({ consumers: [ordered] });
    assert.deepEqual(seen, [1, 2]);
    assert.equal((await delivery(first, "test.ordered")).state, "processed");
  });

  await check("a repeated aggregate version, a foreign cause and a runaway chain are refused", async () => {
    const aggregate = randomUUID();
    const first = await publishRaw(aggregate, 1);
    await assert.rejects(publishRaw(aggregate, 1), /duplicate key/);
    await assert.rejects(publishRaw(randomUUID(), 1, first, B), /causing event does not exist/);
    let parent = first;
    for (let depth = 1; depth <= 8; depth++) parent = await publishRaw(randomUUID(), 1, parent);
    await assert.rejects(publishRaw(randomUUID(), 1, parent), /violates check constraint/);
  });

  await check("a parked delivery is redriven only by a signed-in operator with a reason, and that is recorded", async () => {
    const id = await fresh(a);
    await relay({ consumers: [consumer(async () => { throw new PermanentError("bad_input"); })] });
    const operator = await signIn();
    const why = "incident 12: consumer defect fixed";
    const call = "SELECT events.resolve_parked($1, 'test.recorder', $2, 'redrive', $3, $4)";
    const redrive = (who, named = who.id, reason = why) => as(who, call, [A, id, named, reason]);
    const needSession = /live second-factor session/;
    await assert.rejects(sql(platform, call, [A, id, operator.id, why]), needSession, "no session at all");
    await assert.rejects(redrive({ ...operator, secret: "guess" }), needSession);
    await assert.rejects(redrive(await signIn({ assurance: "password" })), needSession);
    await assert.rejects(redrive(await signIn(), operator.id), needSession, "naming another operator");
    await assert.rejects(redrive(await signIn({ role: false })), /not a platform operator/);
    const gone = await signIn();
    await sql(admin, "UPDATE identity.session SET revoked_at = now() WHERE id = $1", [gone.session]);
    await assert.rejects(redrive(gone), needSession);
    await assert.rejects(redrive(operator, operator.id, "oops"), /violates check constraint/);
    await assert.rejects(sql(appPool, call, [A, id, operator.id, why]), /permission denied/);
    await redrive(operator);
    await relay();
    assert.equal(await effects(id), 1);
    const [log] = await sql(admin, "SELECT * FROM app.event_replay WHERE event_id = $1", [id]);
    assert.deepEqual([log.operator, log.db_user, log.prior_error], [operator.id, "mr_platform", "bad_input"]);
    await assert.rejects(redrive(operator), /no parked delivery/);
  });

  const emailConnection = async () => (await sql(platform, `INSERT INTO app.inbound_connection (tenant_id, channel, label, secret_ref)
    VALUES ($1, 'email', 'mail', 'hooks/a') RETURNING id`, [A]))[0].id;
  const mail = "From: someone@example.com\r\nSubject: help\r\n\r\nMy order is late.\r\n";
  const asMail = { headers: { "content-type": "message/rfc822" } };

  await check("forwarded email is stored as sent, published as email, and each channel takes only its own content type", async () => {
    const box = await emailConnection();
    const r = await send(box, { body: mail, ...asMail });
    assert.equal(r.status, 202);
    const [receipt] = await sql(admin, "SELECT * FROM app.inbound_receipt WHERE id = $1", [r.receiptId]);
    assert.deepEqual([receipt.content_type, receipt.body.toString()], ["message/rfc822", mail]);
    assert.equal((await eventOf(r.receiptId)).data.channel, "email");
    assert.equal((await send(box, { body: "no header block", ...asMail })).result, "quarantined");
    assert.equal((await send(box)).status, 415);
    assert.equal((await send(a, { body: mail, ...asMail })).status, 415);
  });

  await check("a tenant over its backlog limit is told to retry, and only that tenant", async () => {
    await fresh(a);
    const limited = (maxPendingPerTenant, connection) => {
      const body = Buffer.from("{}");
      const headers = signWebhook({ secret: SECRETS["hooks/a"][0], messageId: `msg-${randomUUID()}`, timestamp: Math.floor(Date.now() / 1000), body });
      return ingest({ ingressPool, mintToken, secrets: async (ref) => SECRETS[ref], maxPendingPerTenant },
        { connectionId: connection, headers, body, contentType: "application/json" });
    };
    assert.equal((await limited(1, a)).kind, "rate_limited");
    assert.equal((await limited(10_000, a)).kind, "accepted");
  });

  const age = (receipt, days) => sql(admin, `ALTER TABLE app.inbound_receipt DISABLE TRIGGER receipt_guard;
    UPDATE app.inbound_receipt SET received_at = now() - interval '${days} days' WHERE id = '${receipt}';
    ALTER TABLE app.inbound_receipt ENABLE TRIGGER receipt_guard`);
  const kept = async (receipt) => (await sql(admin, "SELECT has_body FROM app.inbound_receipt WHERE id = $1", [receipt]))[0].has_body;

  await check("content past its retention is erased and recorded; newer content and held content stay", async () => {
    const operator = await signIn();
    const [old, held, recent] = [await send(a), await send(a), await send(a)];
    await age(old.receiptId, 91);
    await age(held.receiptId, 91);
    await age(recent.receiptId, 89);
    const why = "dispute 44: preserve until resolved";
    const [hold] = await as(operator, `INSERT INTO app.content_hold (tenant_id, receipt_id, operator, db_user, reason)
      VALUES ($1, $2, $3, 'x', $4) RETURNING id`, [A, held.receiptId, operator.id, why]);
    assert.equal(await purgeExpiredContent(maintenance), 1);
    assert.deepEqual([await kept(old.receiptId), await kept(held.receiptId), await kept(recent.receiptId)], [false, true, true]);
    const erase = (who, receipt) => as(who, "SELECT app.erase_content($1, $2, $3, 'data subject request 7, verified')", [A, receipt, who.id]);
    await assert.rejects(erase(operator, held.receiptId), /on hold/);
    const releaser = await signIn();
    await as(releaser, "UPDATE app.content_hold SET released_at = now(), released_by = $1 WHERE id = $2", [releaser.id, hold.id]);
    const [row] = await sql(admin, "SELECT operator, released_by FROM app.content_hold WHERE id = $1", [hold.id]);
    assert.deepEqual([row.operator, row.released_by], [operator.id, releaser.id]);
    assert.equal(await purgeExpiredContent(maintenance), 1);
    await erase(operator, recent.receiptId);
    assert.equal(await kept(recent.receiptId), false);
    const log = await sql(admin, "SELECT cause, operator FROM app.content_erasure ORDER BY at");
    assert.deepEqual(log.map((x) => x.cause), ["expired", "expired", "request"]);
    await assert.rejects(erase({ ...operator, secret: "guess" }, old.receiptId), /live second-factor session/);
    await assert.rejects(sql(maintenance, "SELECT body FROM app.inbound_receipt"), /permission denied/);
    await assert.rejects(sql(platform, "SELECT body FROM app.inbound_receipt"), /permission denied/);
    await assert.rejects(sql(maintenance, `INSERT INTO app.content_erasure (tenant_id, receipt_id, cause, operator, db_user, reason)
      VALUES ($1, $2, 'request', $3, 'x', 'a reason long enough to pass')`, [A, old.receiptId, operator.id]), /permission denied|live second-factor/);
  });

  await check("content cannot be erased around the operator sign-in, the record or the retention period", async () => {
    const operator = await signIn();
    const r = await send(a);
    const unrecorded = /needs a recorded erasure/;
    const blank = "UPDATE app.inbound_receipt SET body = NULL WHERE id = $1";
    await assert.rejects(sql(platform, blank, [r.receiptId]), unrecorded, "platform login, plain update");
    await assert.rejects(sql(maintenance, blank, [r.receiptId]), unrecorded, "maintenance login, plain update");
    await assert.rejects(sql(maintenance, `INSERT INTO app.content_erasure (tenant_id, receipt_id, cause, db_user)
      VALUES ($1, $2, 'expired', 'x')`, [A, r.receiptId]), /not past its retention/, "a false expiry record");
    await assert.rejects(sql(platform, "UPDATE app.inbound_connection SET retention_days = 1 WHERE id = $1", [a]), /shortening retention/);
    await sql(platform, "UPDATE app.inbound_connection SET retention_days = 90 WHERE id = $1", [a]);
    assert.equal(await kept(r.receiptId), true);
    await as(operator, "SELECT app.erase_content($1, $2, $3, 'data subject request 8, verified')", [A, r.receiptId, operator.id]);
    assert.equal(await kept(r.receiptId), false);
  });

  await check("the intake and worker processes run end to end from files and environment", async () => {
    const dir = mkdtempSync(join(tmpdir(), "mr-run-"));
    mkdirSync(join(dir, "hooks"));
    writeFileSync(join(dir, "hooks", "a"), SECRETS["hooks/a"][0]);
    writeFileSync(join(dir, "token.key"), KEY.toString("hex"));
    const env = { ...process.env, PGHOST: "127.0.0.1", PGPORT: String(port), PGDATABASE: "mr", MR_PORT: "0", MR_POLL_MS: "100",
      MR_HOUSEKEEPING_MS: "200", MR_SECRETS_DIR: dir, MR_TOKEN_KEY_FILE: join(dir, "token.key"), MR_TOKEN_KID: "k1" };
    const children = [];
    const start = (app) => new Promise((resolve, reject) => {
      const child = spawn("node", [fileURLToPath(new URL(`../../../apps/${app}/main.ts`, import.meta.url))], { env });
      children.push(child);
      let out = "", err = "";
      child.stdout.on("data", (d) => { child.lines = (child.lines ?? "") + d; });
      child.stderr.on("data", (d) => { err += d; });
      child.on("exit", (code) => reject(new Error(`${app} exited ${code}: ${err.slice(-600)}`)));
      child.stdout.on("data", (d) => {
        out += d;
        const line = out.split("\n").find((l) => l.includes("process.started"));
        if (line) resolve(JSON.parse(line));
      });
    });
    try {
      const intake = await start("ingest");
      await start("worker");
      await sleep(1000); // several polls and housekeeping rounds, as mr_relay, mr_app and mr_maintenance
      assert.doesNotMatch(children[1].lines, /worker.failed/);
      assert.equal(children[1].exitCode, null);
      const body = Buffer.from('{"text":"from outside"}');
      const signed = signWebhook({ secret: SECRETS["hooks/a"][0], messageId: `msg-${randomUUID()}`, timestamp: Math.floor(Date.now() / 1000), body });
      const res = await fetch(`http://127.0.0.1:${intake.port}/ingest/v1/webhooks/${a}`,
        { method: "POST", body, headers: { "content-type": "application/json", ...signed } });
      assert.equal(res.status, 202);
      const admin_ = `http://127.0.0.1:${intake.adminPort}`;
      assert.equal((await fetch(`${admin_}/readyz`)).status, 200);
      assert.match(await (await fetch(`${admin_}/metrics`)).text(), /mr_events_total\{name="ingest.accepted"\} 1/);
    } finally {
      for (const child of children) child.kill();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  // leave work behind for the restart step
  for (let i = 0; i < 3; i++) await fresh(a);
}

server.close();
await Promise.all([admin, ingressPool, appPool, relayPool, platform, maintenance].map((p) => p.end()));
process.exit(failed ? 1 : 0);
