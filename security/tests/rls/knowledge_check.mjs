// Governed knowledge against the REAL database: real logins, signed tokens, forced row security, triggers.
// Run by run_knowledge_tests.py. usage: node knowledge_check.mjs <port>
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";
import { withTenant } from "../../../libs/tenant-context/src/with-tenant.ts";
import {
  createDocument, library, publishVersion, purgeVersion, registerSource, rejectVersion, revokeSource, search, submitVersion,
  withdrawVersion,
} from "../../../modules/knowledge/api/index.ts";

const port = Number(process.argv[2]);
const KEY = Buffer.from(process.env.MR_TEST_KEY, "hex");
const A = "aaaaaaaa-0000-0000-0000-000000000000", B = "bbbbbbbb-0000-0000-0000-000000000000";
const pool = (user) => new pg.Pool({ host: "127.0.0.1", port, database: "mr", user, max: 8 });
const [admin, app] = ["postgres", "mr_app"].map(pool);
const sql = async (p, text, v) => (await p.query(text, v)).rows;
const token = (tenantId, principalId, mfa = true) =>
  mintTenantToken({ tenantId, kid: "k1", key: KEY, now: Math.floor(Date.now() / 1000), ...(principalId ? { principalId, mfa } : {}) });
const inTenant = (tenant, who, work, mfa) => withTenant(app, token(tenant, who, mfa), work);
const denied = /authorization denied|step-up required|permission denied|row-level security/;

async function person(tenant, role) {
  const id = (await sql(admin, "INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id"))[0].id;
  const m = (await sql(admin, "INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ($1, $2, 'active') RETURNING id",
    [tenant, id]))[0].id;
  await sql(admin, "INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) VALUES ($1, $2, $3, $2)", [tenant, m, role]);
  return id;
}
const editor = await person(A, "knowledge_editor"), publisher = await person(A, "knowledge_publisher");
const boss = await person(A, "tenant_admin"), agent = await person(A, "support_agent"), nobody = await person(A, "member");
const bossB = await person(B, "tenant_admin");

let failed = 0;
async function check(name, fn) {
  try { await fn(); console.log(`PASS ${name}`); } catch (e) { failed++; console.log(`FAIL ${name}: ${e.stack?.split("\n").slice(0, 4).join(" | ")}`); }
}

const as = (who, work, mfa) => inTenant(A, who, work, mfa);
const source = (label = `handbook ${randomUUID().slice(0, 8)}`) => as(editor, (tx) => registerSource(tx, label));
const day = (offset) => new Date(Date.now() + offset * 86_400_000);
// Each document gets a word of its own, so one case never finds another's text.
async function draft({ content, audience = "internal", from = day(-1), until = null, document, sourceId } = {}) {
  const word = `w${randomUUID().replaceAll("-", "").slice(0, 12)}`;
  const documentId = document ?? await as(editor, async (tx) => createDocument(tx, sourceId ?? await registerSource(tx, `s-${word}`), "Returns"));
  const versionId = await as(editor, (tx) => submitVersion(tx, documentId,
    { content: content ?? `# Returns\n\nThe ${word} may be sent back within thirty days.`, audience, effectiveFrom: from, effectiveUntil: until }));
  return { word, documentId, versionId };
}
const publish = (versionId, who = publisher) => as(who, (tx) => publishVersion(tx, versionId));
const find = async (word, who = agent, purpose = "support") =>
  (await as(who, (tx) => search(tx, { query: word, purpose }))).results;

await check("a draft is found by nobody; once someone else publishes it, readers find it with its source and version", async () => {
  const d = await draft();
  assert.deepEqual(await find(d.word), []);
  assert.deepEqual(await find(d.word, boss), []);
  await publish(d.versionId);
  const [hit, ...rest] = await find(d.word);
  assert.equal(rest.length, 0);
  assert.deepEqual([hit.versionId, hit.documentId, hit.number, hit.heading, hit.title, hit.audience],
    [d.versionId, d.documentId, 1, "Returns", "Returns", "internal"]);
  assert.match(hit.text, /thirty days/);
  assert.ok(hit.sourceId && hit.digest && hit.effectiveFrom);
});

await check("whoever submitted a version cannot publish it, and publishing needs the permission and a second factor", async () => {
  const content = "Own work.";
  const sourceId = await source();
  const documentId = await as(boss, (tx) => createDocument(tx, sourceId, "Mine"));
  const mine = await as(boss, (tx) => submitVersion(tx, documentId, { content, audience: "internal", effectiveFrom: day(-1) }));
  await assert.rejects(publish(mine, boss), /someone else/);
  await assert.rejects(publish(mine, editor), denied);
  await assert.rejects(as(publisher, (tx) => publishVersion(tx, mine), false), denied);
  await assert.rejects(as(agent, (tx) => createDocument(tx, sourceId, "No")), denied);
  await publish(mine);
});

await check("a customer reply sees only knowledge approved for customers", async () => {
  const internal = await draft(), open = await draft({ audience: "customer" });
  await publish(internal.versionId);
  await publish(open.versionId);
  assert.deepEqual(await find(internal.word, agent, "customer_reply"), []);
  assert.equal((await find(open.word, agent, "customer_reply")).length, 1);
  assert.equal((await find(internal.word)).length, 1);
});

await check("a scheduled version takes over on its date, and until then the old one is served", async () => {
  const first = await draft();
  await publish(first.versionId);
  const later = await draft({ document: first.documentId, from: day(30), content: `The ${first.word} may be sent back within ten days.` });
  await publish(later.versionId);
  assert.deepEqual((await find(first.word)).map((h) => h.versionId), [first.versionId]);
  const now = await draft({ document: first.documentId, content: `The ${first.word} may not be sent back.` });
  await publish(now.versionId);
  assert.deepEqual((await find(first.word)).map((h) => h.versionId), [now.versionId]);
});

await check("an expired or withdrawn newest version does not bring the older one back", async () => {
  for (const end of ["withdraw", "expire"]) {
    const first = await draft();
    await publish(first.versionId);
    const second = await draft({ document: first.documentId, content: `New rule for ${first.word}.`,
      until: end === "expire" ? new Date(Date.now() + 1500) : null });
    await publish(second.versionId);
    assert.equal((await find(first.word)).length, 1);
    if (end === "withdraw") await as(publisher, (tx) => withdrawVersion(tx, second.versionId, "found to be wrong"));
    else await new Promise((r) => setTimeout(r, 1700));
    assert.deepEqual(await find(first.word), [], end);
  }
});

await check("an older version cannot be published over a newer one", async () => {
  const first = await draft();
  const second = await draft({ document: first.documentId, content: `Second ${first.word}.` });
  await publish(second.versionId);
  await assert.rejects(publish(first.versionId), /newer version/);
});

await check("revoking a source removes everything it gave, at once", async () => {
  const sourceId = await source();
  const d = await draft({ sourceId });
  await publish(d.versionId);
  assert.equal((await find(d.word)).length, 1);
  await as(publisher, (tx) => revokeSource(tx, sourceId, "no longer trusted"));
  assert.deepEqual(await find(d.word), []);
  await assert.rejects(as(editor, (tx) => createDocument(tx, sourceId, "More")), /revoked/);
});

await check("a reader without write permission cannot read drafts or withdrawn text even by asking the table", async () => {
  const d = await draft();
  const rows = (who) => as(who, async (tx) => [
    (await tx.query("SELECT id FROM app.knowledge_version WHERE id = $1", [d.versionId])).rows.length,
    (await tx.query("SELECT id FROM app.knowledge_passage WHERE version_id = $1", [d.versionId])).rows.length]);
  assert.deepEqual(await rows(agent), [0, 0]);
  assert.deepEqual(await rows(editor), [1, 1]);
  assert.deepEqual(await rows(nobody), [0, 0]);
});

await check("another tenant sees and changes nothing", async () => {
  const d = await draft();
  await publish(d.versionId);
  assert.deepEqual((await inTenant(B, bossB, (tx) => search(tx, { query: d.word, purpose: "support" }))).results, []);
  await assert.rejects(inTenant(B, bossB, (tx) => withdrawVersion(tx, d.versionId, "not mine at all")), /no such version/);
  await assert.rejects(inTenant(B, bossB, (tx) => createDocument(tx, randomUUID(), "x")), /no such source|violates/);
  assert.equal((await find(d.word)).length, 1);
});

await check("a member without knowledge.read is refused, not given an empty answer", async () => {
  await assert.rejects(as(nobody, (tx) => search(tx, { query: "anything", purpose: "support" })), denied);
  await assert.rejects(inTenant(A, undefined, (tx) => search(tx, { query: "anything", purpose: "support" })), denied);
});

await check("published text cannot be altered, and a passage must be the part of the document it claims", async () => {
  const d = await draft();
  await assert.rejects(as(editor, (tx) => tx.query(
    "INSERT INTO app.knowledge_passage (tenant_id, version_id, ordinal, heading, start_at, end_at, body) VALUES (app.current_tenant(), $1, 9, '', 0, 5, 'Lies.')",
    [d.versionId])), /not part of the document/);
  await publish(d.versionId);
  for (const change of ["content = 'x'", "audience = 'customer'", "effective_until = now()", "state = 'draft'"]) {
    await assert.rejects(as(boss, (tx) => tx.query(`UPDATE app.knowledge_version SET ${change} WHERE id = $1`, [d.versionId])), /cannot|never|permission denied/, change);
  }
  await assert.rejects(as(editor, (tx) => tx.query(
    "INSERT INTO app.knowledge_passage (tenant_id, version_id, ordinal, heading, start_at, end_at, body) VALUES (app.current_tenant(), $1, 9, '', 0, 1, '#')",
    [d.versionId])), /draft/);
});

await check("a rejected draft is never published; purging destroys text and passages and keeps the record", async () => {
  const d = await draft();
  await as(publisher, (tx) => rejectVersion(tx, d.versionId, "out of date already"));
  await assert.rejects(publish(d.versionId), /cannot/);
  const live = await draft();
  await publish(live.versionId);
  await assert.rejects(as(publisher, (tx) => purgeVersion(tx, live.versionId)), /withdraw/);
  await as(publisher, (tx) => withdrawVersion(tx, live.versionId, "contains a person's data"));
  await as(publisher, (tx) => purgeVersion(tx, live.versionId));
  const [row] = await sql(admin, "SELECT content, content_sha256, state FROM app.knowledge_version WHERE id = $1", [live.versionId]);
  assert.deepEqual([row.content, row.state], [null, "withdrawn"]);
  assert.match(row.content_sha256, /^[0-9a-f]{64}$/);
  assert.equal((await sql(admin, "SELECT count(*)::int AS n FROM app.knowledge_passage WHERE version_id = $1", [live.versionId]))[0].n, 0);
});

await check("each search leaves evidence of the exact passages, never the words of the question, and it cannot be changed", async () => {
  const d = await draft();
  await publish(d.versionId);
  const { retrievalId, results } = await as(agent, (tx) => search(tx, { query: `${d.word} secretquestion`, purpose: "support" }));
  const [row] = await sql(admin, "SELECT * FROM app.knowledge_retrieval WHERE id = $1", [retrievalId]);
  assert.deepEqual([row.principal, row.purpose, row.strategy], [agent, "support", "lexical-simple-v1"]);
  assert.deepEqual(row.passages, [{ versionId: d.versionId, passageId: results[0].passageId, digest: results[0].digest }]);
  assert.ok(!JSON.stringify(row).includes("secretquestion"));
  await assert.rejects(as(agent, (tx) => tx.query("DELETE FROM app.knowledge_retrieval")), denied);
  await assert.rejects(sql(admin, "UPDATE app.knowledge_retrieval SET purpose = 'x'"), /never/);
});

await check("a question in ordinary words finds the passage that answers it, not one sharing a single word", async () => {
  const d = await draft({ content: "# Parcels\n\nA zebrawood chair arrives in nine working days.\n\n# Other\n\nThe office opens in May." });
  await publish(d.versionId);
  const hits = await find("when does the zebrawood chair arrive in days");
  assert.equal(hits.length, 1);
  assert.match(hits[0].text, /zebrawood/);
});

await check("publishing and withdrawing are announced, once each, with identifiers only", async () => {
  const d = await draft();
  await publish(d.versionId);
  await as(publisher, (tx) => withdrawVersion(tx, d.versionId, "replaced by a new one"));
  const events = await sql(admin, "SELECT type, data FROM app.event WHERE aggregate_id = $1 ORDER BY aggregate_version", [d.versionId]);
  assert.deepEqual(events.map((e) => e.type), ["knowledge.published", "knowledge.withdrawn"]);
  assert.deepEqual(events[0].data, { documentId: d.documentId, versionId: d.versionId });
});

await check("a document has a category from a fixed list; the library shows it and a search can be narrowed to it", async () => {
  const sourceId = await source();
  const make = async (category, word) => {
    const documentId = await as(editor, (tx) => createDocument(tx, sourceId, category ?? "none", category));
    const versionId = await as(editor, (tx) => submitVersion(tx, documentId,
      { content: `The ${word} rule.`, audience: "internal", effectiveFrom: day(-1) }));
    await publish(versionId);
    return documentId;
  };
  const word = `cat${randomUUID().replaceAll("-", "").slice(0, 10)}`;
  const [policy, plain] = [await make("policy", word), await make(undefined, word)];
  const listed = (await as(editor, (tx) => library(tx))).documents;
  assert.deepEqual([policy, plain].map((id) => listed.find((d) => d.id === id).category), ["policy", "other"]);
  const narrowed = (await as(agent, (tx) => search(tx, { query: word, purpose: "support", category: "policy" }))).results;
  assert.deepEqual(narrowed.map((h) => [h.documentId, h.category]), [[policy, "policy"]]);
  assert.equal((await find(word)).length, 2);
  await assert.rejects(as(editor, (tx) => createDocument(tx, sourceId, "x", "gossip")), /violates check constraint/);
});

await check("a search says when two documents it returned give different figures for the same thing", async () => {
  const word = `ret${randomUUID().replaceAll("-", "").slice(0, 10)}`;
  for (const days of [30, 14]) {
    const d = await draft({ content: `# Returns\n\nA ${word} parcel may be returned within ${days} days.` });
    await publish(d.versionId);
  }
  const { results, conflicts } = await as(agent, (tx) => search(tx, { query: `${word} returned`, purpose: "support" }));
  assert.equal(results.length, 2);
  assert.deepEqual(conflicts, [{ passages: results.map((h) => h.passageId), unit: "day", values: results.map((h) => h.text.match(/(\d+) days/)[1]) }]);
});

await check("the system, with no person, reads only what is published, in force and for customers, and writes nothing", async () => {
  const visible = await draft({ audience: "customer" }), internal = await draft(), unpublished = await draft({ audience: "customer" });
  const later = await draft({ audience: "customer", from: day(30) }), gone = await draft({ audience: "customer" });
  for (const d of [visible, internal, later, gone]) await publish(d.versionId);
  await as(publisher, (tx) => withdrawVersion(tx, gone.versionId, "no longer correct"));
  const system = (tenant, text, v) => inTenant(tenant, undefined, async (tx) => (await tx.query(text, v)).rows);
  const ids = [visible, internal, unpublished, later, gone].map((d) => d.versionId);
  assert.deepEqual((await system(A, "SELECT id FROM app.knowledge_version WHERE id = ANY ($1)", [ids])).map((r) => r.id), [visible.versionId]);
  assert.deepEqual((await system(A, "SELECT version_id FROM app.knowledge_passage WHERE version_id = ANY ($1)", [ids])).map((r) => r.version_id),
    [visible.versionId]);
  assert.deepEqual(await system(B, "SELECT id FROM app.knowledge_version WHERE id = ANY ($1)", [ids]), []);
  // Titles and source names too: only those that lead to something it may read.
  await as(editor, (tx) => registerSource(tx, "nothing published here"));
  assert.deepEqual(await system(A, "SELECT title FROM app.knowledge_document d WHERE NOT EXISTS (SELECT 1 FROM app.knowledge_version v WHERE v.document_id = d.id)"), []);
  assert.deepEqual(await system(A, "SELECT label FROM app.knowledge_source s WHERE NOT EXISTS (SELECT 1 FROM app.knowledge_document d WHERE d.source_id = s.id)"), []);
  assert.deepEqual(await system(A, "SELECT * FROM app.knowledge_retrieval"), []);
  await assert.rejects(system(A, "UPDATE app.knowledge_version SET state = 'withdrawn', reason = 'ten characters' WHERE id = $1", [visible.versionId]), denied);
  await assert.rejects(system(A, "INSERT INTO app.knowledge_source (tenant_id, label, owner) VALUES (app.current_tenant(), 'sys', gen_random_uuid())"), denied);
  // A member of the tenant without the permission is not the system, and still sees nothing.
  assert.deepEqual(await as(nobody, async (tx) => (await tx.query("SELECT id FROM app.knowledge_version WHERE id = ANY ($1)", [ids])).rows), []);
});

console.log(failed ? `${failed} failed` : "");
await Promise.all([admin.end(), app.end()]);
process.exit(failed ? 1 : 0);
