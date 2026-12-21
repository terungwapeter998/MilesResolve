// Integration check of the TypeScript session code against the REAL database, as the real identity login role (mr_identity).
// Run by run_identity_tests.py after the migrations are applied. usage: node session_ports_check.mjs <port>
// Prints one line per check and exits non-zero if any failed. No mocks: pg driver, real TCP connection, real migrations.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createIdentityPool, createPgSignInPorts, createPgSessionReader, signIn, refreshSession, signOut, GENERIC_REFUSAL } from "../../../modules/identity-access/api/index.ts";

const port = Number(process.argv[2]);
const pool = createIdentityPool({ host: "127.0.0.1", port, database: "mr", user: "mr_identity", max: 12 });
const ports = createPgSignInPorts(pool);
const reader = createPgSessionReader(pool);
const sha = (s) => createHash("sha256").update(s).digest("hex");
const now = () => Math.floor(Date.now() / 1000);
const results = [];
async function check(name, fn) {
  try { await fn(); results.push(true); console.log(`PASS ${name}`); } catch (e) { results.push(false); console.log(`FAIL ${name}: ${e.message}`); }
}
const one = async (sql, v) => (await pool.query(sql, v)).rows[0];
const count = async (sql, v) => Number((await one(sql, v)).n);
async function linkedPrincipal(provider = "keycloak") {
  const p = (await one("INSERT INTO identity.principal (kind) VALUES ('human') RETURNING id")).id;
  const subject = `sub-${Math.random().toString(36).slice(2)}`;
  await pool.query("INSERT INTO identity.external_identity (principal_id, provider, subject) VALUES ($1, $2, $3)", [p, provider, subject]);
  return { p, assertion: { provider, subject, authenticatedAt: now() - 5, mfa: false } };
}

try {
  await check("a linked identity signs in; the database holds only the digest of the secret", async () => {
    const { p, assertion } = await linkedPrincipal();
    const r = await signIn(ports, { assertion, now: now() });
    assert.ok(r.ok, JSON.stringify(r));
    assert.equal(r.principalId, p);
    const secret = r.refreshToken.split(".")[1];
    const row = await one("SELECT current_hash, assurance, idle_seconds, absolute_expires_at > now() AS live FROM identity.session WHERE id = $1", [r.sessionId]);
    assert.equal(row.current_hash, sha(secret));
    assert.equal(row.assurance, "password");
    assert.equal(row.idle_seconds, 1800);
    assert.equal(row.live, true);
    assert.equal(await count("SELECT count(*) AS n FROM identity.session s WHERE s::text LIKE '%' || $1 || '%'", [secret]), 0, "the raw secret appears in storage");
  });

  await check("an MFA assertion is stored as mfa", async () => {
    const { assertion } = await linkedPrincipal();
    const r = await signIn(ports, { assertion: { ...assertion, mfa: true }, now: now() });
    assert.ok(r.ok);
    assert.equal((await one("SELECT assurance FROM identity.session WHERE id = $1", [r.sessionId])).assurance, "mfa");
  });

  await check("an unknown, unlinked or disabled identity gets no session and the generic message", async () => {
    const before = await count("SELECT count(*) AS n FROM identity.session");
    const stranger = await signIn(ports, { assertion: { provider: "keycloak", subject: "nobody", authenticatedAt: now(), mfa: false }, now: now() });
    assert.ok(!stranger.ok && stranger.publicMessage === GENERIC_REFUSAL);
    const a = await linkedPrincipal();
    await pool.query("UPDATE identity.external_identity SET state = 'unlinked' WHERE principal_id = $1", [a.p]);
    assert.ok(!(await signIn(ports, { assertion: a.assertion, now: now() })).ok);
    const b = await linkedPrincipal();
    await pool.query("UPDATE identity.principal SET state = 'disabled' WHERE id = $1", [b.p]);
    assert.ok(!(await signIn(ports, { assertion: b.assertion, now: now() })).ok);
    const other = await signIn(ports, { assertion: { ...(await linkedPrincipal("other-provider")).assertion, provider: "keycloak" }, now: now() });
    assert.ok(!other.ok, "the same subject under another provider must not match");
    assert.equal(await count("SELECT count(*) AS n FROM identity.session"), before);
  });

  await check("refresh rotates; the old token is a replay that ends the session, newest token included", async () => {
    const { assertion } = await linkedPrincipal();
    const s = await signIn(ports, { assertion, now: now() });
    const r1 = await refreshSession(ports, s.refreshToken);
    assert.ok(r1.ok);
    assert.notEqual(r1.refreshToken, s.refreshToken);
    assert.equal(r1.refreshToken.split(".")[0], s.sessionId);
    const replay = await refreshSession(ports, s.refreshToken);
    assert.deepEqual(replay, { ok: false, reason: "replay" });
    assert.deepEqual(await refreshSession(ports, r1.refreshToken), { ok: false, reason: "revoked" });
  });

  await check("eight concurrent refreshes of one token: exactly one succeeds", async () => {
    const { assertion } = await linkedPrincipal();
    const s = await signIn(ports, { assertion, now: now() });
    const out = await Promise.all(Array.from({ length: 8 }, () => refreshSession(ports, s.refreshToken)));
    assert.equal(out.filter((r) => r.ok).length, 1, JSON.stringify(out.map((r) => r.ok || r.reason)));
    assert.ok(out.filter((r) => !r.ok).every((r) => r.reason === "replay" || r.reason === "revoked"));
  });

  await check("a made-up token, a wrong secret and a malformed token do not refresh anything", async () => {
    const { assertion } = await linkedPrincipal();
    const s = await signIn(ports, { assertion, now: now() });
    assert.deepEqual(await refreshSession(ports, `${s.sessionId}.${"x".repeat(43)}`), { ok: false, reason: "unknown" });
    assert.deepEqual(await refreshSession(ports, `${"0".repeat(8)}-0000-4000-8000-${"0".repeat(12)}.${"x".repeat(43)}`), { ok: false, reason: "unknown" });
    assert.deepEqual(await refreshSession(ports, "garbage"), { ok: false, reason: "malformed" });
    assert.ok((await refreshSession(ports, s.refreshToken)).ok, "the real session must be untouched by the failed attempts");
  });

  await check("disabling the principal ends its sessions at once, in the database", async () => {
    const { p, assertion } = await linkedPrincipal();
    const s1 = await signIn(ports, { assertion, now: now() });
    const s2 = await signIn(ports, { assertion, now: now() });
    await pool.query("UPDATE identity.principal SET state = 'disabled' WHERE id = $1", [p]);
    assert.equal(await count("SELECT count(*) AS n FROM identity.session WHERE principal_id = $1 AND revoked_at IS NOT NULL", [p]), 2);
    assert.deepEqual(await refreshSession(ports, s1.refreshToken), { ok: false, reason: "revoked" });
    assert.deepEqual(await refreshSession(ports, s2.refreshToken), { ok: false, reason: "revoked" });
  });

  await check("an expired session cannot refresh", async () => {
    const { assertion } = await linkedPrincipal();
    const s = await signIn(ports, { assertion, now: now() });
    await pool.query("UPDATE identity.session SET last_seen_at = now() - interval '2 hours' WHERE id = $1", [s.sessionId]);
    assert.deepEqual(await refreshSession(ports, s.refreshToken), { ok: false, reason: "expired" });
  });

  await check("logout needs the current token: a stale token or a bare session id ends nothing", async () => {
    const { assertion } = await linkedPrincipal();
    const s = await signIn(ports, { assertion, now: now() });
    const r1 = await refreshSession(ports, s.refreshToken);
    assert.deepEqual(await signOut(ports, s.refreshToken), { ok: false }, "a stale token must not end the session");
    assert.deepEqual(await signOut(ports, `${s.sessionId}.${"y".repeat(43)}`), { ok: false });
    assert.equal(await count("SELECT count(*) AS n FROM identity.session WHERE id = $1 AND revoked_at IS NULL", [s.sessionId]), 1);
    assert.deepEqual(await signOut(ports, r1.refreshToken), { ok: true });
    assert.deepEqual(await signOut(ports, r1.refreshToken), { ok: false }, "already ended");
    assert.deepEqual(await refreshSession(ports, r1.refreshToken), { ok: false, reason: "revoked" });
  });

  await check("the session reader sees a live session only for its current token, and stops at revoke, rotation, expiry, idleness and a disabled principal", async () => {
    const mk = async (mfa) => { const a = await linkedPrincipal(); const r = await signIn(ports, { assertion: { ...a.assertion, mfa }, now: now() }); assert.ok(r.ok); return { a, r, secret: r.refreshToken.split(".")[1] }; };
    const live = await mk(true);
    assert.deepEqual(await reader.lookup(live.r.sessionId, sha(live.secret)), { principalId: live.a.p, assurance: "mfa" });
    assert.equal(await reader.lookup(live.r.sessionId, sha("wrong")), undefined, "wrong secret");
    assert.equal(await reader.lookup("00000000-0000-4000-8000-000000000000", sha(live.secret)), undefined, "other session id");
    const rot = await refreshSession(ports, live.r.refreshToken);
    assert.ok(rot.ok);
    assert.equal(await reader.lookup(live.r.sessionId, sha(live.secret)), undefined, "the rotated-away token no longer identifies the session");
    assert.ok(await reader.lookup(live.r.sessionId, sha(rot.refreshToken.split(".")[1])));
    const out = await mk(false);
    await signOut(ports, out.r.refreshToken);
    assert.equal(await reader.lookup(out.r.sessionId, sha(out.secret)), undefined, "revoked");
    const idle = await mk(false);
    await pool.query("UPDATE identity.session SET last_seen_at = now() - interval '31 minutes' WHERE id = $1", [idle.r.sessionId]);
    assert.equal(await reader.lookup(idle.r.sessionId, sha(idle.secret)), undefined, "idle too long");
    const dis = await mk(false);
    await pool.query("UPDATE identity.principal SET state = 'disabled' WHERE id = $1", [dis.a.p]);
    assert.equal(await reader.lookup(dis.r.sessionId, sha(dis.secret)), undefined, "disabled principal");
    assert.equal(await count("SELECT count(*) AS n FROM identity.session WHERE id = $1 AND revoked_at IS NOT NULL", [dis.r.sessionId]), 1);
    await assert.rejects(reader.lookup("not-a-uuid", sha("x")), "a malformed id is an error, never a session");
  });

  await check("a database that cannot be reached refuses sign-in and refresh instead of failing open", async () => {
    const dead = createPgSignInPorts(createIdentityPool({ host: "127.0.0.1", port: port + 1, database: "mr", user: "mr_identity" }));
    const r = await signIn(dead, { assertion: { provider: "keycloak", subject: "x", authenticatedAt: now(), mfa: false }, now: now() });
    assert.ok(!r.ok && r.publicMessage === GENERIC_REFUSAL);
    assert.deepEqual(await refreshSession(dead, `${"1".repeat(8)}-1111-4111-8111-${"1".repeat(12)}.${"x".repeat(43)}`), { ok: false, reason: "dependency" });
  });

  await check("the identity role used by this code cannot read tenant data or memberships", async () => {
    for (const t of ["app.customer", "app.membership", "app.role_assignment", "platform.tenant"]) {
      await assert.rejects(pool.query(`SELECT 1 FROM ${t}`), /permission denied/, t);
    }
  });
} finally {
  await pool.end();
}
const failed = results.filter((r) => !r).length;
console.log(`${results.length} checks, ${failed} failed`);
process.exit(failed ? 1 : 0);
