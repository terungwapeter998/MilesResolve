// Customer identity against the REAL database: real login role, signed tokens with real memberships, real intake and relay.
// Run by run_customer_tests.py. usage: node customer_check.mjs <port>
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";
import { withTenant } from "../../../libs/tenant-context/src/with-tenant.ts";
import { relayOnce } from "../../../libs/events/src/relay.ts";
import { ingest, purgeExpiredContent, signWebhook } from "../../../modules/interaction/api/index.ts";
import { arrivals, assembleContext, compare, eraseCustomer, expireCustomers, findCustomers, identityStats, merge, openCandidates, reassign,
  resolve, reverseMerge, setRetention, tenantsWithRetention, unlinkIdentifier, verifyIdentifier }
  from "../../../modules/customer/api/index.ts";
import { consumers } from "../../../apps/worker/consumers.ts";

import { createConsoleHandler } from "../../../apps/console/api.ts";
import { createServer } from "node:http";

const port = Number(process.argv[2]);
const KEY = Buffer.from(process.env.MR_TEST_KEY, "hex");
const A = "aaaaaaaa-0000-0000-0000-000000000000", B = "bbbbbbbb-0000-0000-0000-000000000000";
const pool = (user) => new pg.Pool({ host: "127.0.0.1", port, database: "mr", user, max: 12 });
const [admin, app, ingressPool, relayPool] = ["postgres", "mr_app", "mr_ingress", "mr_relay"].map(pool);
const sql = async (p, text, v) => (await p.query(text, v)).rows;
const count = async (from, v) => Number((await sql(admin, `SELECT count(*) AS n FROM ${from}`, v))[0].n);
const token = (tenantId, principalId, mfa = true) =>
  mintTenantToken({ tenantId, kid: "k1", key: KEY, now: Math.floor(Date.now() / 1000), ...(principalId ? { principalId, mfa } : {}) });
const inTenant = (tenant, who, work, mfa) => withTenant(app, token(tenant, who, mfa), work);

async function person(tenant, role) {
  const id = (await sql(admin, "INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id"))[0].id;
  const m = (await sql(admin, "INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ($1, $2, 'active') RETURNING id",
    [tenant, id]))[0].id;
  if (role) await sql(admin, "INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) VALUES ($1, $2, $3, $2)", [tenant, m, role]);
  return id;
}
const [boss, steward, agent, nobody] = [await person(A, "tenant_admin"), await person(A, "identity_steward"),
  await person(A, "support_agent"), await person(A, "member")];
const bossB = await person(B, "tenant_admin");

const source = async (tenant, who, account, authoritative, system = "provider") => inTenant(tenant, who, async (tx) =>
  (await tx.query(`INSERT INTO app.identity_source (tenant_id, system, account, label, authoritative)
    VALUES (app.current_tenant(), $1, $2, $2, $3) RETURNING id`, [system, account, authoritative])).rows[0].id);
await source(A, boss, "crm", true);
await source(A, boss, "shop", true);
await source(A, boss, "chat", false);
await source(B, bossB, "crm", true);

const say = (account, assertion, { tenant = A, recordId = `r-${randomUUID()}`, who } = {}) => inTenant(tenant, who, (tx) =>
  resolve(tx, { system: "provider", account, recordId, observedAt: new Date(), assertion }));
const unique = () => randomUUID().slice(0, 8);
const newCustomer = async (extra = {}, account = "crm") => (await say(account, { externalId: `x-${unique()}`, ...extra })).customerId;
const identifiers = (customer) => sql(admin,
  "SELECT id, kind, value, state, namespace FROM app.customer_identifier WHERE customer_id = $1 AND state <> 'unlinked' ORDER BY kind, value", [customer]);
const state = async (id) => (await sql(admin, "SELECT state, merged_into FROM app.customer_entity WHERE id = $1", [id]))[0];
const denied = /authorization denied|step-up required|permission denied/;

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.stack?.split("\n").slice(0, 4).join(" | ")}`); }
}

await check("an authoritative source's new identifier makes one customer; the same record again changes nothing", async () => {
  const assertion = { externalId: `x-${unique()}`, email: `${unique()}@x.test`, name: "Ada" };
  const first = await say("crm", assertion, { recordId: "rec-1" });
  assert.equal(first.outcome, "NEW_CUSTOMER");
  const again = await say("crm", assertion, { recordId: "rec-1" });
  assert.deepEqual([again.duplicate, again.decisionId, again.customerId], [true, first.decisionId, first.customerId]);
  assert.deepEqual((await identifiers(first.customerId)).map((i) => [i.kind, i.state]), [["email", "observed"], ["external", "verified"]]);
  assert.equal((await say("crm", { externalId: assertion.externalId })).outcome, "EXACT_VERIFIED_MATCH");
});

await check("the same name, the same address or a shared telephone never merge two people", async () => {
  const email = `${unique()}@x.test`, phone = "+2348030001111";
  const one = await newCustomer({ email, phone, name: "Sam" });
  const two = await say("crm", { externalId: `x-${unique()}`, email, phone, name: "Sam" });
  assert.equal(two.outcome, "NEW_CUSTOMER", "a different provider id is a different customer");
  assert.notEqual(two.customerId, one);
  assert.equal(await count("app.duplicate_candidate WHERE $1 IN (customer_a, customer_b)", [one]), 1);
  const guess = await say("chat", { email });
  assert.deepEqual([guess.outcome, guess.customerId], ["POSSIBLE_MATCH", undefined]);
});

await check("a source that is not authoritative creates and verifies nothing, whatever it claims", async () => {
  const email = `${unique()}@x.test`;
  const claimed = await say("chat", { externalId: "i-am-the-ceo", email, verified: true });
  assert.deepEqual([claimed.outcome, claimed.customerId], ["NO_MATCH", undefined]);
  assert.equal((await say("never-registered", { externalId: "1" })).outcome, "INSUFFICIENT_EVIDENCE");
});

await check("the same provider identifier under another account is another namespace", async () => {
  const externalId = `x-${unique()}`;
  const crm = await say("crm", { externalId }), shop = await say("shop", { externalId });
  assert.deepEqual([crm.outcome, shop.outcome], ["NEW_CUSTOMER", "NEW_CUSTOMER"]);
  assert.notEqual(crm.customerId, shop.customerId);
});

await check("a verified address associates only when an authoritative source verifies it; contradictions are conflicts", async () => {
  const email = `${unique()}@x.test`;
  const one = await newCustomer({ email });
  const [mail] = await identifiers(one);
  await inTenant(A, steward, (tx) => verifyIdentifier(tx, mail.id, "code sent to the address"));
  assert.equal((await say("chat", { email, verified: true })).outcome, "PROBABLE_MATCH");
  const matched = await say("shop", { externalId: `s-${unique()}`, email, verified: true });
  assert.deepEqual([matched.outcome, matched.customerId], ["DETERMINISTIC_MATCH", one]);
  const other = await say("crm", { externalId: `x-${unique()}`, email, verified: true });
  assert.deepEqual([other.outcome, other.customerId], ["CONFLICT", undefined], "the crm already knows this person under another id");
});

await check("ten assertions about one unknown person at once make one customer", async () => {
  const externalId = `x-${unique()}`;
  const all = await Promise.all(Array.from({ length: 10 }, () => say("crm", { externalId })));
  assert.equal(new Set(all.map((r) => r.customerId)).size, 1, JSON.stringify(all.map((r) => r.outcome)));
  assert.equal(await count("app.customer_identifier WHERE value = $1", [externalId]), 1);
});

await check("an address moves to its new owner only after it is released, and history keeps both", async () => {
  const email = `${unique()}@x.test`;
  const old = await newCustomer({ email }), next = await newCustomer({ email });
  const id = async (c) => (await identifiers(c)).find((i) => i.kind === "email").id;
  await inTenant(A, steward, async (tx) => verifyIdentifier(tx, await id(old), "checked by phone"));
  await assert.rejects(inTenant(A, steward, async (tx) => verifyIdentifier(tx, await id(next), "checked by phone")), /duplicate key/);
  const released = await id(old);
  await inTenant(A, steward, (tx) => unlinkIdentifier(tx, released));
  await inTenant(A, steward, async (tx) => verifyIdentifier(tx, await id(next), "checked by phone"));
  assert.equal(await count("app.customer_identifier WHERE value = $1", [email]), 2);
  await assert.rejects(sql(admin, "UPDATE app.customer_identifier SET state = 'observed' WHERE id = $1", [released]), /unlinked is final/);
});

await check("only the right person with a second factor can merge, and only a safe merge", async () => {
  const a = await newCustomer({ email: `${unique()}@x.test`, name: "A" }, "crm"), b = await newCustomer({}, "shop");
  const why = "same person confirmed by invoice";
  for (const who of [agent, nobody, undefined]) await assert.rejects(inTenant(A, who, (tx) => merge(tx, a, b, why)), denied);
  await assert.rejects(inTenant(A, steward, (tx) => merge(tx, a, b, why), false), /step-up/);
  const sameProvider = await newCustomer();
  await assert.rejects(inTenant(A, steward, (tx) => merge(tx, a, sameProvider, why)), /two different customers/);
  await assert.rejects(inTenant(A, steward, (tx) => merge(tx, a, a, why)), /check constraint|both customers/);
  await assert.rejects(inTenant(A, steward, (tx) => tx.query("UPDATE app.customer_entity SET state = 'merged', merged_into = $2 WHERE id = $1", [a, b])),
    /only through a merge/);
  const [anIdentifier] = await identifiers(a);
  await assert.rejects(inTenant(A, steward, (tx) => tx.query("UPDATE app.customer_identifier SET customer_id = $2 WHERE id = $1", [anIdentifier.id, b])),
    /only through a merge/);
});

await check("a merge moves what belongs to the record, keeps the record, and can be given back exactly", async () => {
  const email = `${unique()}@x.test`;
  const from = await newCustomer({ email, name: "Old Name" }, "crm"), to = await newCustomer({ name: "New Name" }, "shop");
  const before = await identifiers(from);
  const review = await inTenant(A, steward, (tx) => compare(tx, from, to));
  assert.deepEqual([review.blocking, review.wouldMove.identifiers], [[], 2]);
  assert.ok(!JSON.stringify(review).includes(email), "review shows addresses in full");
  const mergeId = await inTenant(A, steward, (tx) => merge(tx, from, to, "same person confirmed by invoice"));
  assert.deepEqual(await state(from), { state: "merged", merged_into: to });
  assert.equal((await identifiers(to)).length, 3);
  const context = await inTenant(A, agent, (tx) => assembleContext(tx, { customerId: from, purpose: "support", categories: ["profile"] }));
  assert.deepEqual([context.customer.id, context.conflicts], [to, ["display_name"]]);
  const later = await say("shop", { externalId: (await identifiers(to)).find((i) => i.kind === "external" && !before.some((x) => x.value === i.value)).value,
    phone: "+2348030002222" });
  assert.equal(later.customerId, to);
  await inTenant(A, steward, (tx) => reverseMerge(tx, mergeId, "they are twins after all"));
  assert.deepEqual(await state(from), { state: "active", merged_into: null });
  assert.deepEqual((await identifiers(from)).map((i) => i.id), before.map((i) => i.id));
  assert.ok((await identifiers(to)).some((i) => i.value === "+2348030002222"), "what arrived after the merge stays");
  await assert.rejects(inTenant(A, steward, (tx) => reverseMerge(tx, mergeId, "a second time is refused")), /only one reversal/);
});

await check("two opposite merges at once: exactly one happens", async () => {
  const a = await newCustomer({}, "crm"), b = await newCustomer({}, "shop");
  const both = await Promise.allSettled([inTenant(A, steward, (tx) => merge(tx, a, b, "same person confirmed by invoice")),
    inTenant(A, steward, (tx) => merge(tx, b, a, "same person confirmed by invoice"))]);
  assert.equal(both.filter((r) => r.status === "fulfilled").length, 1, both.map((r) => r.reason?.message).join(" / "));
  assert.equal(await count("app.customer_entity WHERE id = ANY($1) AND state = 'active'", [[a, b]]), 1);
});

await check("a merge that fails part way changes nothing", async () => {
  const a = await newCustomer({ name: "n" }, "crm"), b = await newCustomer({}, "shop");
  await sql(admin, `CREATE FUNCTION public.boom() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RAISE EXCEPTION ''boom''; END';
                    CREATE TRIGGER zz_boom BEFORE UPDATE ON app.customer_fact FOR EACH ROW EXECUTE FUNCTION public.boom()`);
  try {
    await assert.rejects(inTenant(A, steward, (tx) => merge(tx, a, b, "same person confirmed by invoice")), /boom/);
  } finally {
    await sql(admin, "DROP TRIGGER zz_boom ON app.customer_fact; DROP FUNCTION public.boom()");
  }
  assert.deepEqual([(await state(a)).state, (await identifiers(a)).length, await count("app.customer_merge WHERE source_id = $1", [a])], ["active", 1, 0]);
});

await check("facts are superseded, never overwritten, and the system cannot replace a verified one", async () => {
  const customer = await newCustomer({ name: "Reported Name" });
  const crm = (await sql(admin, "SELECT id FROM app.identity_source WHERE tenant_id = $1 AND account = 'crm'", [A]))[0].id;
  const add = (who, value, verification) => inTenant(A, who, async (tx) => (await tx.query(
    `INSERT INTO app.customer_fact (tenant_id, customer_id, attribute, value, source_id, verification)
     VALUES (app.current_tenant(), $1, 'display_name', $2, $3, $4) RETURNING id`, [customer, value, crm, verification])).rows[0].id);
  await assert.rejects(add(agent, "Legal Name", "verified"), denied);
  await assert.rejects(add(undefined, "Legal Name", "verified"), denied);
  const verified = await add(steward, "Legal Name", "verified");
  const newer = await add(undefined, "Nickname", "unverified");
  const replace = (who) => inTenant(A, who, (tx) => tx.query("UPDATE app.customer_fact SET superseded_by = $2 WHERE id = $1", [verified, newer]));
  await assert.rejects(replace(undefined), /only its own unverified|authorization denied/);
  await assert.rejects(replace(agent), denied);
  await assert.rejects(inTenant(A, steward, (tx) => tx.query("UPDATE app.customer_fact SET value = 'x' WHERE id = $1", [verified])), /never rewritten/);
});

await check("context is for a signed-in person with a purpose, shows what it withholds, and is recorded", async () => {
  const email = `${unique()}@x.test`;
  const customer = await newCustomer({ email, name: "Ada" });
  const request = { customerId: customer, purpose: "support", categories: ["profile", "identifiers"] };
  await assert.rejects(inTenant(A, undefined, (tx) => assembleContext(tx, request)), denied);
  await assert.rejects(inTenant(A, nobody, (tx) => assembleContext(tx, request)), denied);
  await assert.rejects(inTenant(A, agent, (tx) => assembleContext(tx, { ...request, includeSensitive: true })), denied);
  const plain = await inTenant(A, agent, (tx) => assembleContext(tx, request));
  assert.equal(plain.identifiers.find((i) => i.kind === "email").value, `${email[0]}***@x.test`);
  const full = await inTenant(A, steward, (tx) => assembleContext(tx, { ...request, includeSensitive: true }));
  assert.equal(full.identifiers.find((i) => i.kind === "email").value, email);
  const ai = await inTenant(A, steward, (tx) => assembleContext(tx, { ...request, purpose: "ai_assist", includeSensitive: true }));
  assert.ok(ai.restricted.includes("sensitive_not_for_ai") && !JSON.stringify(ai.identifiers).includes(email));
  assert.equal(await count("app.context_access WHERE customer_id = $1", [customer]), 3);
});

await check("another tenant can neither see, match, merge nor read a customer", async () => {
  const externalId = `x-${unique()}`, email = `${unique()}@x.test`;
  const mine = (await say("crm", { externalId, email })).customerId;
  const theirs = await say("crm", { externalId, email }, { tenant: B });
  assert.equal(theirs.outcome, "NEW_CUSTOMER", "the other tenant's record was matched");
  assert.notEqual(theirs.customerId, mine);
  await assert.rejects(inTenant(B, bossB, (tx) => assembleContext(tx, { customerId: mine, purpose: "support", categories: ["profile"] })), /no such customer/);
  await assert.rejects(inTenant(B, bossB, (tx) => merge(tx, mine, theirs.customerId, "attempt across the boundary")), /both customers|foreign key/);
  await assert.rejects(inTenant(B, boss, (tx) => openCandidates(tx)), denied);
  assert.equal((await inTenant(B, bossB, (tx) => tx.query("SELECT count(*)::int AS n FROM app.customer_identifier WHERE customer_id = $1", [mine]))).rows[0].n, 0);
});

await check("decisions and evidence cannot be rewritten, and the actor is the token's, not the row's", async () => {
  await assert.rejects(say("crm", { externalId: `x-${unique()}` }, { who: agent }), denied, "resolving as a person needs customer.verify");
  const r = await say("crm", { externalId: `x-${unique()}` }, { who: steward });
  assert.equal((await sql(admin, "SELECT actor FROM app.identity_decision WHERE id = $1", [r.decisionId]))[0].actor, steward);
  await assert.rejects(sql(admin, "UPDATE app.identity_decision SET outcome = 'NO_MATCH' WHERE id = $1", [r.decisionId]), /never removed or rewritten/);
  await assert.rejects(sql(admin, "DELETE FROM app.identity_evidence"), /never removed or rewritten/);
});

await check("a signed webhook becomes evidence, a decision and a linked customer through the real worker", async () => {
  const platform = pool("mr_platform");
  const connection = (await sql(platform, "INSERT INTO app.inbound_connection (tenant_id, label, secret_ref) VALUES ($1, 'crm hook', 'hooks/a') RETURNING id", [A]))[0].id;
  await platform.end();
  await source(A, boss, connection, true, "connection");
  const secret = "a".repeat(32);
  const post = async (sender) => {
    const body = Buffer.from(JSON.stringify({ sender, text: "where is my order" }));
    const headers = signWebhook({ secret, messageId: `msg-${randomUUID()}`, timestamp: Math.floor(Date.now() / 1000), body });
    return ingest({ ingressPool, mintToken: token, secrets: async () => [secret] }, { connectionId: connection, headers, body, contentType: "application/json" });
  };
  const drain = async () => {
    for (let i = 0; i < 5; i++) await relayOnce({ relayPool, appPool: app, mintToken: token, consumers, batch: 100, perTenant: 100 });
  };
  const externalId = `hook-${unique()}`;
  const first = await post({ id: externalId, email: `${unique()}@x.test`, name: "Ada" });
  const second = await post({ id: externalId });
  const anonymous = await post(undefined);
  await drain();
  const linked = await sql(admin, "SELECT receipt_id, customer_id FROM app.interaction_customer WHERE receipt_id = ANY($1)",
    [[first.receiptId, second.receiptId, anonymous.receiptId]]);
  assert.equal(linked.length, 2);
  const operator = pool("mr_platform");
  await assert.rejects(sql(operator, "DELETE FROM app.interaction_sender"), /removed only when the content is erased/);
  await operator.end();
  await assert.rejects(sql(admin, "UPDATE app.inbound_receipt SET body = body WHERE id = $1", [first.receiptId]), /only the content can be erased/);
  assert.equal(await count("app.interaction_sender WHERE receipt_id = $1", [first.receiptId]), 1, "a write that erases nothing removed it");
  assert.equal(new Set(linked.map((l) => l.customer_id)).size, 1);
  assert.equal(await count("app.event_delivery WHERE consumer = 'customer.resolve' AND state <> 'processed'"), 0);
  assert.ok((await count("app.event WHERE type = 'customer.resolved'")) >= 2);
  assert.ok(!(await sql(admin, "SELECT data::text AS d FROM app.event WHERE type LIKE 'customer.%'")).some((r) => r.d.includes("@")));
});

await check("erasing a customer removes the values and keeps the record that it happened", async () => {
  const email = `${unique()}@x.test`;
  const old = await newCustomer({ email, name: "Ada" }, "crm"), survivor = await newCustomer({}, "shop");
  await inTenant(A, steward, (tx) => merge(tx, old, survivor, "same person confirmed by invoice"));
  await assert.rejects(inTenant(A, steward, (tx) => eraseCustomer(tx, survivor, "subject request 12, identity checked")), denied);
  await inTenant(A, boss, (tx) => eraseCustomer(tx, survivor, "subject request 12, identity checked"));
  assert.deepEqual([(await state(survivor)).state, (await state(old)).state], ["erased", "erased"]);
  assert.equal(await count("app.customer_identifier WHERE value = $1", [email]), 0);
  assert.equal(await count("app.customer_fact WHERE customer_id = ANY($1) AND value IS NOT NULL", [[old, survivor]]), 0);
  await assert.rejects(inTenant(A, agent, (tx) => assembleContext(tx, { customerId: survivor, purpose: "support", categories: ["profile"] })), /no such customer/);
});

await check("a duplicate candidate is one row per pair, judged by a person with a reason, and rejection merges nothing", async () => {
  const email = `${unique()}@x.test`;
  const a = await newCustomer({ email }, "crm"), b = await newCustomer({ email }, "shop");
  await say("shop", { externalId: (await identifiers(b)).find((i) => i.kind === "external").value, email });
  const [low, high] = [a, b].sort();
  assert.equal(await count("app.duplicate_candidate WHERE customer_a = $1 AND customer_b = $2", [low, high]), 1);
  assert.ok((await inTenant(A, steward, (tx) => openCandidates(tx, 500))).some((x) => x.customerA === low && x.customerB === high));
  const judge = (who, to, reason) => inTenant(A, who, (tx) => tx.query(
    "UPDATE app.duplicate_candidate SET state = $3, review_reason = $4 WHERE customer_a = $1 AND customer_b = $2", [low, high, to, reason]));
  await assert.rejects(judge(agent, "rejected", "they are different people"), denied);
  await assert.rejects(judge(undefined, "rejected", "they are different people"), denied);
  await assert.rejects(judge(steward, "merged", "pretend it was merged"), /merged comes from merging/);
  await judge(steward, "rejected", "they are different people");
  assert.deepEqual([(await state(a)).state, (await state(b)).state], ["active", "active"]);
});

await check("relationships join a person to an organisation, and sources are administered only with authority", async () => {
  const person_ = await newCustomer();
  const org = await inTenant(A, agent, async (tx) => (await tx.query(
    "INSERT INTO app.customer_entity (tenant_id, kind) VALUES (app.current_tenant(), 'organisation') RETURNING id")).rows[0].id);
  const src = (await sql(admin, "SELECT id FROM app.identity_source WHERE tenant_id = $1 AND account = 'crm'", [A]))[0].id;
  const relate = (who, from, to, verification) => inTenant(A, who, (tx) => tx.query(
    `INSERT INTO app.customer_relationship (tenant_id, person_id, organisation_id, relation, source_id, verification)
     VALUES (app.current_tenant(), $1, $2, 'authorised_contact', $3, $4)`, [from, to, src, verification]));
  await assert.rejects(relate(undefined, person_, org, "unverified"), denied);
  await assert.rejects(relate(agent, person_, org, "verified"), denied);
  await assert.rejects(relate(steward, org, person_, "unverified"), /active person and an active organisation/);
  await relate(agent, person_, org, "unverified");
  const change = (who, set) => inTenant(A, who, (tx) => tx.query(`UPDATE app.customer_relationship SET ${set} WHERE person_id = $1`, [person_]));
  await change(steward, "verification = 'verified'");
  await assert.rejects(change(agent, "verification = 'unverified'"), denied);
  await assert.rejects(change(agent, "ended_at = now()"), denied);
  await assert.rejects(change(steward, "verification = 'unverified'"), /not withdrawn/);
  await assert.rejects(inTenant(A, steward, (tx) => merge(tx, person_, org, "same person confirmed by invoice")), /not one customer/);
  for (const who of [steward, agent, undefined]) await assert.rejects(source(A, who, `s-${unique()}`, true), denied);
});

await check("what arrived while two records were one can be given back, by a reviewer, and nothing else can", async () => {
  const from = await newCustomer({ name: "From" }, "crm"), to = await newCustomer({}, "shop");
  const externalId = (await identifiers(to))[0].value, older = (await identifiers(to))[0].id;
  const mergeId = await inTenant(A, steward, (tx) => merge(tx, from, to, "same person confirmed by invoice"));
  await say("shop", { externalId, email: `${unique()}@x.test` });
  await assert.rejects(inTenant(A, steward, (tx) => reassign(tx, mergeId, { identifiers: [older] }, "belongs to the other person")), /has not been reversed/);
  await inTenant(A, steward, (tx) => reverseMerge(tx, mergeId, "they are twins after all"));
  const later = await inTenant(A, steward, (tx) => arrivals(tx, mergeId));
  assert.deepEqual(later.map((x) => x.what), ["identifiers"]);
  await assert.rejects(inTenant(A, agent, (tx) => reassign(tx, mergeId, { identifiers: [later[0].id] }, "belongs to the other person")), denied);
  await assert.rejects(inTenant(A, steward, (tx) => reassign(tx, mergeId, { identifiers: [older] }, "belongs to the other person")), /only what arrived/);
  await inTenant(A, steward, (tx) => reassign(tx, mergeId, { identifiers: [later[0].id] }, "belongs to the other person"));
  assert.ok((await identifiers(from)).some((i) => i.id === later[0].id));
  assert.deepEqual(await inTenant(A, steward, (tx) => arrivals(tx, mergeId)), []);
});

await check("erasing a customer erases their messages at the next sweep, except those on hold", async () => {
  const connection = (await sql(admin, "SELECT id::text FROM app.inbound_connection WHERE tenant_id = $1 LIMIT 1", [A]))[0].id;
  const secret = "a".repeat(32), externalId = `erase-${unique()}`;
  const post = async () => {
    const body = Buffer.from(JSON.stringify({ sender: { id: externalId }, text: "hello" }));
    const headers = signWebhook({ secret, messageId: `msg-${randomUUID()}`, timestamp: Math.floor(Date.now() / 1000), body });
    return ingest({ ingressPool, mintToken: token, secrets: async () => [secret] }, { connectionId: connection, headers, body, contentType: "application/json" });
  };
  const [plain, held] = [await post(), await post()];
  for (let i = 0; i < 5; i++) await relayOnce({ relayPool, appPool: app, mintToken: token, consumers, batch: 100, perTenant: 100 });
  const customer = (await sql(admin, "SELECT customer_id AS id FROM app.interaction_customer WHERE receipt_id = $1", [plain.receiptId]))[0].id;
  // placed as the owner for brevity: the operator path to place a hold is exercised in run_event_tests.py
  await sql(admin, `ALTER TABLE app.content_hold DISABLE TRIGGER content_hold_guard;
    INSERT INTO app.content_hold (tenant_id, receipt_id, operator, db_user, reason)
      VALUES ('${A}', '${held.receiptId}', gen_random_uuid(), 'test', 'litigation hold for the test case');
    ALTER TABLE app.content_hold ENABLE TRIGGER content_hold_guard`);
  await inTenant(A, boss, (tx) => eraseCustomer(tx, customer, "subject request 13, identity checked"));
  const maintenance = pool("mr_maintenance");
  await purgeExpiredContent(maintenance);
  await maintenance.end();
  const left = async (id) => count("app.inbound_receipt WHERE id = $1 AND body IS NOT NULL", [id]);
  assert.deepEqual([await left(plain.receiptId), await left(held.receiptId)], [0, 1]);
  assert.equal(await count("app.content_erasure WHERE receipt_id = $1 AND cause = 'customer_erased'", [plain.receiptId]), 1);
});

await check("inactive customers expire only when a period is set, and monitoring carries counts alone", async () => {
  const old = await newCustomer({ name: "Quiet" });
  const expire = () => inTenant(A, undefined, (tx) => expireCustomers(tx, 500));
  assert.equal(await expire(), 0, "no period, no erasure");
  await assert.rejects(inTenant(A, steward, (tx) => setRetention(tx, 30)), denied);
  await inTenant(A, boss, (tx) => setRetention(tx, 30));
  assert.equal(await expire(), 0, "nothing is old yet");
  await assert.rejects(inTenant(A, undefined, (tx) => tx.query(`INSERT INTO app.customer_erasure (tenant_id, customer_id, cause, reason)
    VALUES (app.current_tenant(), $1, 'retention', 'retention period elapsed with no activity')`, [old])), /not past its retention/);
  await sql(admin, `ALTER TABLE app.customer_entity DISABLE TRIGGER USER; ALTER TABLE app.customer_identifier DISABLE TRIGGER USER;
    ALTER TABLE app.customer_fact DISABLE TRIGGER USER;
    UPDATE app.customer_entity SET created_at = now() - interval '40 days' WHERE id = '${old}';
    UPDATE app.customer_identifier SET last_seen_at = now() - interval '40 days' WHERE customer_id = '${old}';
    UPDATE app.customer_fact SET recorded_at = now() - interval '40 days' WHERE customer_id = '${old}';
    ALTER TABLE app.customer_entity ENABLE TRIGGER USER; ALTER TABLE app.customer_identifier ENABLE TRIGGER USER;
    ALTER TABLE app.customer_fact ENABLE TRIGGER USER`);
  const maintenance = pool("mr_maintenance");
  assert.deepEqual(await tenantsWithRetention(maintenance), [A]);
  assert.equal(await expire(), 1);
  assert.equal((await state(old)).state, "erased");
  const stats = await identityStats(maintenance);
  assert.ok(stats.some((s) => s.metric === "erasures" && s.label === "retention" && s.value === 1));
  assert.ok(!JSON.stringify(stats).includes(A));
  await assert.rejects(sql(maintenance, "SELECT value FROM app.customer_identifier"), denied);
  await maintenance.end();
});

await check("the console answers only a signed-in person with permission, and searches exact values", async () => {
  const email = `${unique()}@x.test`;
  const customer = await newCustomer({ email });
  assert.deepEqual((await inTenant(A, agent, (tx) => findCustomers(tx, email))).map((c) => c.id), [customer]);
  assert.deepEqual(await inTenant(A, agent, (tx) => findCustomers(tx, email.slice(2))), []);
  const server = createServer(createConsoleHandler({ appPool: app, auth: async (_q, res) => void res.end(), log: () => {} }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const call = (path, who, init = {}) => fetch(`http://127.0.0.1:${server.address().port}${path}`,
    { ...init, headers: { ...(who === null ? {} : { authorization: `Bearer ${token(A, who)}` }), ...init.headers } });
  try {
    assert.equal((await call(`/api/customers/${customer}/context`, null)).status, 401);
    assert.equal((await call(`/api/customers/${customer}/context`, undefined)).status, 403, "a system token is not a person");
    assert.equal((await call(`/api/customers/${customer}/context`, nobody)).status, 403);
    assert.equal((await call(`/api/customers/${customer}/context`, agent)).status, 200);
    const refusals = await sql(admin, "SELECT actor_principal::text AS who, detail FROM app.security_event WHERE event_type = 'access.denied' AND tenant_id = $1", [A]);
    assert.ok(refusals.some((r) => r.who === nobody && r.detail === "customer.read:DENY"), JSON.stringify(refusals));
    assert.equal((await call("/api/merge", agent, { method: "POST", headers: { "content-type": "text/plain" }, body: "{}" })).status, 400);
    const page = await call("/", null);
    assert.match(page.headers.get("content-security-policy"), /default-src 'self'/);
    assert.equal((await call("/../package.json", null)).status, 404);
  } finally {
    server.close();
    server.closeAllConnections();
  }
});

async function withConsole(work) {
  const server = createServer(createConsoleHandler({ appPool: app, auth: async (_q, res) => void res.end(), log: () => {} }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  // who: a principal id, or undefined for a system token. With a body the request is a POST.
  const call = async (path, who, body, { tenant = A, mfa = true } = {}) => {
    const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, {
      headers: { authorization: `Bearer ${token(tenant, who, mfa)}`, ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { method: "POST", body: JSON.stringify(body) } : {}) });
    return { status: res.status, body: await res.json() };
  };
  try { await work(call); } finally { server.close(); server.closeAllConnections(); }
}

await check("a person with customer.administer registers a source in the console, and messages from it then resolve", () => withConsole(async (call) => {
  const connection = (await sql(admin, `INSERT INTO app.inbound_connection (tenant_id, channel, label, secret_ref, max_per_minute, retention_days)
    VALUES ($1, 'webhook', 'console source', 'conn-src', 600, 30) RETURNING id`, [A]))[0].id;
  const secret = "w".repeat(48);
  const send = async () => {
    const body = Buffer.from(JSON.stringify({ text: "hello", sender: { id: `ext-${unique()}` } }));
    const headers = signWebhook({ secret, messageId: `m-${randomUUID()}`, timestamp: Math.floor(Date.now() / 1000), body });
    const r = await ingest({ ingressPool, mintToken: token, secrets: async () => [secret] },
      { connectionId: connection, headers, body, contentType: "application/json" });
    assert.equal(r.kind, "accepted");
    await relayOnce({ relayPool, appPool: app, mintToken: (t) => token(t), consumers, log() {} });
    return count("app.interaction_customer WHERE receipt_id = $1", [r.receiptId]);
  };
  assert.equal(await send(), 0, "nothing is linked before the source is registered");

  const wanted = { system: "connection", account: connection.toUpperCase(), label: "Web shop", authoritative: true };
  for (const who of [agent, steward, nobody, undefined]) assert.equal((await call("/api/sources", who, wanted)).status, 403);
  assert.equal((await call("/api/sources", boss, wanted, { mfa: false })).status, 403);
  for (const bad of [{ system: "other" }, { account: "not-a-connection-id" }, { label: " " }, { label: "x".repeat(101) }, { authoritative: "yes" }]) {
    assert.equal((await call("/api/sources", boss, { ...wanted, ...bad })).status, 400, JSON.stringify(bad));
  }
  const made = await call("/api/sources", boss, wanted);
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.equal((await call("/api/sources", boss, wanted)).status, 409);
  assert.equal(await send(), 1);

  const listed = await call("/api/sources", boss);
  assert.deepEqual(listed.body.filter((s) => s.id === made.body.id).map((s) => [s.system, s.account, s.label, s.authoritative, s.revokedAt]),
    [["connection", connection, "Web shop", true, null]]);
  assert.equal((await call("/api/sources", agent)).status, 403);
  assert.ok(!(await call("/api/sources", bossB, undefined, { tenant: B })).body.some((s) => s.id === made.body.id));
}));

await check("the console verifies and unlinks an identifier for those the database allows", () => withConsole(async (call) => {
  const customer = await newCustomer({ email: `${unique()}@x.test` });
  const context = await call(`/api/customers/${customer}/context`, agent);
  const mail = context.body.identifiers.find((i) => i.kind === "email");
  assert.equal(mail.id, (await identifiers(customer)).find((i) => i.kind === "email").id);
  const verify = `/api/identifiers/${mail.id}/verify`, unlink = `/api/identifiers/${mail.id}/unlink`;
  const how = { method: "code sent to the address" };

  for (const who of [agent, nobody, undefined]) assert.equal((await call(verify, who, how)).status, 403);
  assert.equal((await call(verify, steward, how, { mfa: false })).status, 403);
  for (const method of [undefined, " ", "x".repeat(101)]) assert.equal((await call(verify, steward, { method })).status, 400);
  assert.equal((await call(verify, bossB, how, { tenant: B })).status, 404);
  assert.equal((await call(unlink, bossB, {}, { tenant: B })).status, 404);
  assert.equal((await call(verify, steward, how)).status, 200);
  assert.equal((await call(verify, steward, how)).status, 404);

  assert.equal((await call(unlink, agent, {})).status, 403, "a verified identifier needs customer.verify");
  assert.equal((await call(unlink, steward, {})).status, 200);
  assert.equal((await call(unlink, steward, {})).status, 409);
  assert.deepEqual((await identifiers(customer)).map((i) => i.kind), ["external"]);
}));

await check("erasure names the living record, once: a merged or already erased one is refused", async () => {
  const from = await newCustomer({ email: `${unique()}@x.test` }), to = await newCustomer({}, "shop");
  await inTenant(A, steward, (tx) => merge(tx, from, to, "same person confirmed by invoice"));
  const erase = (id) => inTenant(A, boss, (tx) => eraseCustomer(tx, id, "subject request 21, identity checked"));
  await assert.rejects(erase(from), /active record/);
  await erase(to);
  assert.deepEqual([(await state(from)).state, (await state(to)).state], ["erased", "erased"]);
  await assert.rejects(erase(to), /active record/);
});

await check("a merge never leaves a verification behind on the record that goes away", async () => {
  const email = `${unique()}@x.test`;
  const a = await newCustomer({ email }), b = await newCustomer({ email }, "shop");
  const mail = (await identifiers(a)).find((i) => i.kind === "email");
  await inTenant(A, steward, (tx) => verifyIdentifier(tx, mail.id, "code sent to the address"));
  await assert.rejects(inTenant(A, steward, (tx) => merge(tx, a, b, "same person confirmed by invoice")), /other way round/);
  await inTenant(A, steward, (tx) => merge(tx, b, a, "same person confirmed by invoice"));
  assert.equal((await identifiers(a)).find((i) => i.kind === "email").state, "verified");
});

await check("reversing a merge brings back the other comparisons the merge set aside", async () => {
  const email = `${unique()}@x.test`;
  const a = await newCustomer({ email }, "crm"), c = await newCustomer({ email }, "shop"), b = await newCustomer({}, "shop");
  await say("shop", { externalId: (await identifiers(c)).find((i) => i.kind === "external").value, email });
  const [low, high] = [a, c].sort();
  const pair = async () => (await sql(admin, "SELECT state FROM app.duplicate_candidate WHERE customer_a = $1 AND customer_b = $2", [low, high]))[0].state;
  assert.equal(await pair(), "open");
  const id = await inTenant(A, steward, (tx) => merge(tx, a, b, "same person confirmed by invoice"));
  assert.equal(await pair(), "superseded");
  await inTenant(A, steward, (tx) => reverseMerge(tx, id, "they are twins after all"));
  assert.equal(await pair(), "open");
});

await Promise.all([admin, app, ingressPool, relayPool].map((p) => p.end()));
process.exitCode = failed ? 1 : 0;
