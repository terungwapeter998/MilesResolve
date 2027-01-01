// Phase 23 against a real database: the lifecycle through the console's HTTP routes, then what someone holding the
// application's own database login and a valid token could try. Scenario ids (C-nn) match the adversarial catalogue.
// Run by run_configuration_tests.py. usage: node configuration_check.mjs <port>
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import pg from "pg";
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";
import { withTenant } from "../../../libs/tenant-context/src/with-tenant.ts";
import { createConsoleHandler } from "../../../apps/console/api.ts";
import { defineWorkflow, startWorkflow } from "../../../modules/workflow/api/index.ts";

const port = Number(process.argv[2]);
const KEY = Buffer.from(process.env.MR_TEST_KEY, "hex");
const A = "aaaaaaaa-0000-0000-0000-000000000000", B = "bbbbbbbb-0000-0000-0000-000000000000";
const [admin, app] = ["postgres", "mr_app"].map((user) => new pg.Pool({ host: "127.0.0.1", port, database: "mr", user, max: 6 }));
const sql = async (text, v) => (await admin.query(text, v)).rows;

const tenantOf = new Map();
async function person(roles, tenant = A) {
  const id = (await sql("INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id"))[0].id;
  const m = (await sql("INSERT INTO app.membership (tenant_id, principal_id, status) VALUES ($1, $2, 'active') RETURNING id", [tenant, id]))[0].id;
  for (const role of roles) {
    await sql("INSERT INTO app.role_assignment (tenant_id, membership_id, role, granted_by) VALUES ($1, $2, $3, $2)", [tenant, m, role]);
  }
  tenantOf.set(id, tenant);
  return id;
}
const token = (who, mfa = true) =>
  mintTenantToken({ tenantId: tenantOf.get(who), kid: "k1", key: KEY, now: Math.floor(Date.now() / 1000), principalId: who, mfa });
const inTenant = (who, work) => withTenant(app, token(who), work);

const server = createServer(createConsoleHandler({ appPool: app, auth: async (_q, res) => void res.end(), log: () => {} }));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
async function call(method, path, who, body, mfa = true) {
  const res = await fetch(`http://127.0.0.1:${server.address().port}${path}`, { method,
    headers: { authorization: `Bearer ${token(who, mfa)}`, "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}) });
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
    results.push(`FAIL ${name}: ${String(error.message).replaceAll("\n", " ").slice(0, 600)}`);
  }
}

const boss = await person(["tenant_admin"]);
const author = await person(["config_author"]);
const narrow = await person(["config_publisher"]);   // publishes, but may not define workflows
const approver = await person(["authorization_approver"]);
const approver2 = await person(["authorization_approver"]);
const wrote = await person(["config_author", "authorization_approver"]);
const member = await person(["member"]);
const stranger = await person(["tenant_admin"], B);
const why = "changed for the test, with a reason long enough";

// The operator switches these on; no tenant role can.
for (const t of ["operator_write", "record_change"]) await admin.query(`ALTER TABLE ai.operation_type DISABLE TRIGGER ${t}`);
const operation = (name, state) => sql("UPDATE ai.operation_type SET state = $2 WHERE operation = $1", [name, state]);
await operation("refund.request", "ACTIVE");
for (const t of ["operator_write", "record_change"]) await admin.query(`ALTER TABLE ai.workflow_switch DISABLE TRIGGER ${t}`);
await sql("UPDATE ai.workflow_switch SET state = 'ACTIVE'");

const path = (id, v, suffix = "") => `/api/configurations/${id}/versions/${v}${suffix}`;
const publish = (who, id, v, environment, extra = {}) =>
  call("POST", path(id, v, "/publish"), who, { environment, action: "publish", replaces: null, reason: why, ...extra });
const create = (name, extra = {}) => ok("POST", "/api/configurations", author, { kind: "workflow", name, title: `Test ${name}`, note: "first", ...extra });
const submit = async (who, id, v = 1) => {
  const current = await ok("GET", path(id, v), who);
  const got = await ok("POST", path(id, v, "/submit"), who, { revision: current.revision });
  assert.equal(got.submitted, true, JSON.stringify(got.findings));
  return got;
};
/** Phase 16's own flow: decide, ask, approve by each voter, take the grant. */
async function approval(publisher, id, v, voters) {
  const found = (await ok("GET", `/api/configurations/${id}`, publisher)).versions.find((x) => x.version === v).approval;
  const { audience, ...asked } = found;
  const decision = await ok("POST", "/api/authorization/decisions", publisher, { idempotencyKey: randomUUID(), ...asked });
  assert.match(decision.outcome, /REQUIRES_/, JSON.stringify(decision));
  const request = await ok("POST", `/api/authorization/decisions/${decision.id}/approval`, publisher, { reason: why });
  for (const voter of voters) await ok("POST", `/api/authorization/requests/${request.id}/approved`, voter, { reason: why });
  const grant = await call("POST", `/api/authorization/decisions/${decision.id}/grant`, publisher, { audience });
  return { decision, request, grant };
}
const promote = async (who, id, v) => {
  for (const environment of ["testing", "staging"]) {
    const { active } = await ok("GET", `/api/configurations/${id}`, who);
    await ok("POST", path(id, v, "/publish"), who, { environment, replaces: active[environment] ?? null, reason: why });
  }
};

let flow;
await check("a draft from a template validates, simulates, exports and is submitted", async () => {
  flow = await create("damaged-goods", { template: "damaged_product_review" });
  assert.equal((await ok("POST", path(flow.id, 1, "/validate"), author, {})).errors, 0);
  const runs = async () => (await sql("SELECT count(*)::int AS n FROM app.workflow_run"))[0].n;
  const before = await runs();
  const sim = await ok("POST", path(flow.id, 1, "/simulate"), author, { answers: { inspect: "declined" } });
  assert.equal(sim.outcome, "succeeded");
  assert.equal(await runs(), before, "C-41 a simulation starts nothing");
  assert.match((await ok("GET", path(flow.id, 1, "/export"), author)).sha256, /^[0-9a-f]{64}$/);
  await submit(author, flow.id);
});

await check("C-42 submitted content cannot be changed, by route or by statement", async () => {
  const v = await ok("GET", path(flow.id, 1), author);
  await refused(call("POST", path(flow.id, 1), author, { revision: v.revision, content: v.content, note: "again" }), 409, /changed/);
  await assert.rejects(inTenant(author, (tx) => tx.query(
    "UPDATE app.config_version SET content = '{}', revision = revision + 1 WHERE config_id = $1", [flow.id])), /never changed|cannot become/);
  await assert.rejects(inTenant(author, (tx) => tx.query("DELETE FROM app.config_version")), /permission denied|never removed/);
});

await check("C-43 the digest, risk and author are the database's, whatever is claimed", async () => {
  await assert.rejects(inTenant(author, (tx) => tx.query("UPDATE app.config_version SET sha256 = 'x' WHERE config_id = $1", [flow.id])), /permission denied/);
  await assert.rejects(inTenant(author, (tx) => tx.query("UPDATE app.config_version SET risk = 2 WHERE config_id = $1", [flow.id])), /permission denied/);
  await assert.rejects(inTenant(author, (tx) => tx.query("UPDATE app.config_version SET created_by = $1", [boss])), /permission denied/);
});

await check("C-44 an author cannot publish, and publishing needs a second factor", async () => {
  await refused(publish(author, flow.id, 1, "testing"), 403);
  await refused(call("POST", path(flow.id, 1, "/publish"), boss, { environment: "testing", replaces: null, reason: why }, false), 403, /second factor/);
});

await check("C-45 environments are passed in order", async () => {
  await refused(publish(boss, flow.id, 1, "production"), 409, /approval/);
  await refused(publish(boss, flow.id, 1, "staging"), 409, /testing first/);
  await promote(boss, flow.id, 1);
});

await check("C-46 production refuses a missing, made-up or bypassed approval", async () => {
  await refused(publish(boss, flow.id, 1, "production"), 409, /approval/);
  await refused(publish(boss, flow.id, 1, "production", { grantId: randomUUID() }), 409, /grant does not hold/);
  await assert.rejects(inTenant(boss, (tx) => tx.query(
    `INSERT INTO app.config_deployment (tenant_id, config_id, version_id, version, environment, action, replaces, sha256, risk, grant_id, actor, reason)
     SELECT app.current_tenant(), config_id, id, 0, 'production', 'publish', NULL, '', 0, NULL, app.current_principal(), $2
     FROM app.config_version WHERE config_id = $1`, [flow.id, why])), /needs an approval/);
});

await check("C-47 a grant is refused until someone has approved", async () => {
  const { grant } = await approval(boss, flow.id, 1, []);
  assert.equal(grant.status, 409, JSON.stringify(grant.body));
});

let used;
await check("an approved publication defines the workflow in Phase 17, which can start it", async () => {
  const { grant } = await approval(boss, flow.id, 1, [approver]);
  assert.equal(grant.status, 200, JSON.stringify(grant.body));
  used = grant.body.id;
  const got = await ok("POST", path(flow.id, 1, "/publish"), boss, { environment: "production", replaces: null, reason: why, grantId: used });
  assert.equal(got.workflowVersion, 1);
  await inTenant(boss, (tx) => startWorkflow(tx, "damaged-goods", {}, why));
});

await check("C-48 the same name cannot be defined around the platform", async () => {
  await assert.rejects(inTenant(boss, (tx) => defineWorkflow(tx, "damaged-goods", [{ kind: "wait", minutes: 1 }], why)), /published from the configuration platform/);
});

await check("C-49 a publisher without the right to define workflows gains none from configuration", async () => {
  const other = await create("returns-desk", { template: "damaged_product_review" });
  await submit(author, other.id);
  await promote(narrow, other.id, 1);
  const { grant } = await approval(narrow, other.id, 1, [approver]);
  await refused(call("POST", path(other.id, 1, "/publish"), narrow, { environment: "production", replaces: null, reason: why, grantId: grant.body.id }), 403);
  const after = await ok("GET", `/api/configurations/${other.id}`, boss);
  assert.equal(after.active.production, undefined, "nothing was half published");
  const [{ consumed }] = await sql("SELECT consumed_at AS consumed FROM app.authz_grant WHERE id = $1", [grant.body.id]);
  assert.equal(consumed, null, "the grant rolled back with the refused publication");
});

await check("C-50 two people editing one draft: the second is told, not overwritten", async () => {
  const next = await ok("POST", `/api/configurations/${flow.id}/drafts`, author, { from: 1, note: "second" });
  const v = await ok("GET", path(flow.id, next.version), author);
  v.content.nodes[0].config.title = "Look at the photographs again";
  await ok("POST", path(flow.id, 2), author, { revision: 1, content: v.content, note: "clearer" });
  await refused(call("POST", path(flow.id, 2), boss, { revision: 1, content: v.content, note: "mine" }), 409, /changed/);
  await refused(call("POST", path(flow.id, 2, "/submit"), author, { revision: 1 }), 409, /changed/);
  await refused(call("POST", `/api/configurations/${flow.id}/drafts`, author, { from: 1, note: "third" }), 409);
  const { changes } = await ok("GET", path(flow.id, 2, "/diff?from=1"), author);
  assert.deepEqual(changes.map((c) => c.what), ["step inspect: title"]);
});

await check("C-51 whoever wrote a version does not approve it", async () => {
  const own = await ok("POST", "/api/configurations", wrote, { kind: "workflow", name: "self-approved", title: "Self approved", note: "mine", template: "onboarding_checks" });
  await submit(wrote, own.id);
  await promote(boss, own.id, 1);
  const { grant } = await approval(boss, own.id, 1, [wrote]);
  await refused(call("POST", path(own.id, 1, "/publish"), boss, { environment: "production", replaces: null, reason: why, grantId: grant.body.id }), 403, /permission/);
});

await check("C-52 a publication made on stale information is refused", async () => {
  await submit(author, flow.id, 2);
  await promote(boss, flow.id, 2);
  const { grant } = await approval(boss, flow.id, 2, [approver]);
  await refused(call("POST", path(flow.id, 2, "/publish"), boss, { environment: "production", replaces: null, reason: why, grantId: grant.body.id }), 409, /changed since/);
  const got = await ok("POST", path(flow.id, 2, "/publish"), boss, { environment: "production", replaces: 1, reason: why, grantId: grant.body.id });
  assert.equal(got.workflowVersion, 2);
});

await check("C-53 a used grant, or a grant for another version, buys nothing", async () => {
  await refused(call("POST", path(flow.id, 1, "/publish"), boss, { environment: "production", action: "rollback", replaces: 2, reason: why, grantId: used }), 409, /grant does not hold/);
  const fresh = await approval(boss, flow.id, 1, [approver]);
  await refused(call("POST", path(flow.id, 2, "/suspend"), author, { reason: why }), 403);
  await ok("POST", path(flow.id, 2, "/suspend"), boss, { reason: why });
  await assert.rejects(inTenant(boss, (tx) => startWorkflow(tx, "damaged-goods", {}, why)), /workflow/);
  await refused(call("POST", path(flow.id, 2, "/publish"), boss, { environment: "production", action: "rollback", replaces: null, reason: why, grantId: fresh.grant.body.id }), 409, /grant does not hold/);
  const got = await ok("POST", path(flow.id, 1, "/publish"), boss, { environment: "production", action: "rollback", replaces: null, reason: why, grantId: fresh.grant.body.id });
  assert.equal(got.workflowVersion, 3);
  await inTenant(boss, (tx) => startWorkflow(tx, "damaged-goods", {}, why));
});

await check("C-54 rollback cannot be used to skip promotion", async () => {
  const next = await create("never-promoted", { template: "onboarding_checks" });
  await submit(author, next.id);
  await refused(call("POST", path(next.id, 1, "/publish"), boss, { environment: "testing", action: "rollback", replaces: null, reason: why }), 409, /was active there/);
  await refused(call("POST", path(next.id, 1, "/suspend"), boss, { reason: why }), 409, /active in production/);
});

await check("C-55 money without an approval step needs two approvers, and one kind of approval does not stand for the other", async () => {
  const risky = await create("fast-refund", { content: { start: "pay", edges: [{ from: "pay", to: "done", port: "next" }],
    nodes: [{ id: "pay", type: "action", x: 0, y: 0, config: { operation: "refund.request" } }, { id: "done", type: "end", x: 1, y: 0, config: {} }],
    tests: [{ id: "paid", answers: {}, expect: "succeeded" }] } });
  await submit(author, risky.id);
  const [v] = (await ok("GET", `/api/configurations/${risky.id}`, boss)).versions;
  assert.equal(v.risk, 4);
  assert.equal(v.approval.operation, "configuration.publish_critical");
  await promote(boss, risky.id, 1);
  const weak = await ok("POST", "/api/authorization/decisions", boss, { idempotencyKey: randomUUID(), operation: "configuration.publish",
    resourceType: "configuration", resourceId: v.id, parameters: v.approval.parameters });
  const req = await ok("POST", `/api/authorization/decisions/${weak.id}/approval`, boss, { reason: why });
  await ok("POST", `/api/authorization/requests/${req.id}/approved`, approver, { reason: why });
  const weakGrant = await ok("POST", `/api/authorization/decisions/${weak.id}/grant`, boss, { audience: "configuration.publish" });
  await refused(publish(boss, risky.id, 1, "production", { grantId: weakGrant.id }), 409, /grant does not hold/);
  const one = await approval(boss, risky.id, 1, [approver]);
  assert.equal(one.grant.status, 409, "one approver is not enough");
  const two = await approval(boss, risky.id, 1, [approver, approver2]);
  assert.equal(two.grant.status, 200, JSON.stringify(two.grant.body));
  await operation("refund.request", "DISABLED");
  await refused(publish(boss, risky.id, 1, "production", { grantId: two.grant.body.id }), 409, /switched off/); // C-56
  await operation("refund.request", "ACTIVE");
});

await check("C-57 another workspace sees and changes nothing", async () => {
  assert.equal((await ok("GET", "/api/configurations", stranger)).configurations.length, 0);
  await refused(call("GET", `/api/configurations/${flow.id}`, stranger), 404);
  await refused(call("GET", path(flow.id, 1, "/export"), stranger), 404);
  await refused(publish(stranger, flow.id, 1, "testing"), 404);
  await refused(call("POST", path(flow.id, 1, "/withdraw"), stranger, {}), 404);
  const seen = await inTenant(stranger, (tx) => tx.query("SELECT count(*)::int AS n FROM app.config_version WHERE tenant_id = $1", [A]));
  assert.equal(seen.rows[0].n, 0);
  await assert.rejects(inTenant(stranger, (tx) => tx.query(
    "INSERT INTO app.config_definition (tenant_id, kind, name, title, created_by) VALUES ($1, 'workflow', 'planted', 'Planted', $2)", [A, stranger])),
    /row-level security|denied/);
});

await check("C-58 a member without the permission reads nothing", async () => {
  await refused(call("GET", "/api/configurations", member), 403);
  await refused(call("GET", "/api/configurations/schema", member), 403);
  const seen = await inTenant(member, (tx) => tx.query("SELECT count(*)::int AS n FROM app.config_version"));
  assert.equal(seen.rows[0].n, 0);
});

await check("service levels reach Phase 20 on publication, and roll back to the earlier figures", async () => {
  const sla = await ok("POST", "/api/configurations", author, { kind: "sla_targets", name: "retail-sla", title: "Retail SLA", note: "first", template: "standard_service_levels" });
  const figure = async () => (await sql("SELECT first_response_minutes AS m FROM app.support_sla WHERE tenant_id = $1 AND priority = 1", [A]))[0]?.m;
  const live = async (v, extra) => {
    const { grant } = await approval(boss, sla.id, v, [approver]);
    await ok("POST", path(sla.id, v, "/publish"), boss, { environment: "production", reason: why, grantId: grant.body.id, ...extra });
  };
  await submit(author, sla.id);
  await promote(boss, sla.id, 1);
  assert.equal(await figure(), undefined, "testing and staging change no live figure");
  await live(1, { replaces: null });
  assert.equal(await figure(), 30);
  await ok("POST", `/api/configurations/${sla.id}/drafts`, author, { from: 1, note: "faster" });
  const v2 = await ok("GET", path(sla.id, 2), author);
  v2.content.targets[0].firstResponseMinutes = 15;
  await ok("POST", path(sla.id, 2), author, { revision: 1, content: v2.content, note: "faster" });
  await submit(author, sla.id, 2);
  await promote(boss, sla.id, 2);
  await live(2, { replaces: 1 });
  assert.equal(await figure(), 15);
  await live(1, { replaces: 2, action: "rollback" });
  assert.equal(await figure(), 30);
  await refused(call("POST", path(sla.id, 1, "/suspend"), boss, { reason: why }), 409, /roll back/);
});

await check("policy parameters become a Phase 15 draft, which Phase 15 still has to approve", async () => {
  const p = await ok("POST", "/api/configurations", author, { kind: "policy_parameters", name: "shop-returns", title: "Returns", note: "first", template: "thirty_day_returns" });
  await submit(author, p.id);
  await promote(boss, p.id, 1);
  const { grant } = await approval(boss, p.id, 1, [approver]);
  const got = await ok("POST", path(p.id, 1, "/publish"), boss, { environment: "production", replaces: null, reason: why, grantId: grant.body.id });
  assert.equal(got.policyDraft.key, "tenant.shop-returns");
  const [row] = await sql("SELECT state FROM app.decision_policy_version WHERE tenant_id = $1 AND policy_key = 'tenant.shop-returns'", [A]);
  assert.equal(row.state, "draft"); // C-59 publishing a configuration publishes no policy
});

await check("C-60 an imported document is untrusted: it is stored, refused at submission and never run", async () => {
  const bad = await create("imported", { content: { nodes: [{ id: "a", type: "shell", x: 0, y: 0, config: { cmd: "curl evil" } }], edges: [], start: "a", tests: [] } });
  const got = await ok("POST", path(bad.id, 1, "/submit"), author, { revision: 1 });
  assert.equal(got.submitted, false);
  await assert.rejects(inTenant(author, (tx) => tx.query(
    `UPDATE app.config_version SET state = 'submitted', compiled = '{"steps":[]}', compiler_version = 'x',
       report = '{"errors":0,"sha256":"forged"}', revision = revision + 1 WHERE config_id = $1`, [bad.id])), /not passed validation/);
  await refused(call("POST", "/api/configurations", author, { kind: "workflow", name: "huge", title: "Huge", note: "x".repeat(10),
    content: { padding: "x".repeat(70_000) } }), 409);
});

await check("every deployment left an event and Phase 19 evidence, without the reason's words", async () => {
  const [{ n }] = await sql("SELECT count(*)::int AS n FROM app.config_deployment WHERE tenant_id = $1", [A]);
  const [{ e }] = await sql("SELECT count(*)::int AS e FROM app.event WHERE tenant_id = $1 AND type LIKE 'configuration.%'", [A]);
  const evidence = await sql("SELECT payload::text AS p FROM ledger.intake WHERE tenant_id = $1 AND producer = 'configuration.deployment'", [A]);
  assert.equal(e, n);
  assert.equal(evidence.length, n);
  assert.ok(evidence.every((r) => !r.p.includes("reason long enough") && r.p.includes("reason_sha256")));
  await assert.rejects(inTenant(boss, (tx) => tx.query("UPDATE app.config_deployment SET reason = $1", [why])), /permission denied|never rewritten/);
});

console.log(results.join("\n"));
server.close();
await Promise.all([admin.end(), app.end()]);
