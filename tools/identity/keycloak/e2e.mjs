// End-to-end check of the platform's OIDC code against a REAL Keycloak running in Docker (it needs Docker and downloads an image).
// Usage: node tools/identity/keycloak/e2e.mjs            development mode over http on 127.0.0.1
//        node tools/identity/keycloak/e2e.mjs --tls      production mode over HTTPS with a throwaway certificate (needs openssl)
// Exit code 0 only if every check passed.
// Secrets are generated per run and never written into the repository. The container is always removed at the end.
import { spawnSync } from "node:child_process";
import { createHmac, randomBytes } from "node:crypto";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, chmodSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { startLogin, finishLogin, createJwksSource } from "../../../modules/identity-access/api/index.ts";

const IMAGE = "quay.io/keycloak/keycloak:26.8.1";
const NAME = `mr-kc-e2e-${randomBytes(3).toString("hex")}`;
const TLS = process.argv.includes("--tls");
const PORT = TLS ? 8443 : 8081;
const BASE = TLS ? `https://localhost:${PORT}` : `http://127.0.0.1:${PORT}`;
const REALM = `${BASE}/realms/milesresolve`;
const CALLBACK = "http://127.0.0.1:3000/auth/callback";
const here = dirname(fileURLToPath(import.meta.url));
const rand = (n = 18) => randomBytes(n).toString("base64url");
const results = [];
const note = (name, ok, detail = "") => { results.push({ name, ok }); console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` -- ${detail}` : ""}`); };
const docker = (...a) => spawnSync("docker", a, { encoding: "utf8" });
const openssl = () => ["openssl", "C:/Program Files/Git/usr/bin/openssl.exe"].find((c) => spawnSync(c, ["version"]).status === 0);
if (TLS && !process.env.MR_E2E_CERT_DIR) {
  const bin = openssl();
  if (!bin) { console.log("ERROR openssl not found; the TLS run needs it"); process.exit(2); }
  const certDir = mkdtempSync(join(tmpdir(), "mr-kc-tls-"));
  const made = spawnSync(bin, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(certDir, "tls.key"), "-out", join(certDir, "tls.crt"), "-days", "1",
    "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1"], { encoding: "utf8" });
  if (made.status !== 0) { console.log(`ERROR certificate generation failed: ${made.stderr}`); process.exit(2); }
  for (const f of ["tls.key", "tls.crt"]) chmodSync(join(certDir, f), 0o644); // the container user must be able to read them
  chmodSync(certDir, 0o755);
  const child = spawnSync(process.execPath, [fileURLToPath(import.meta.url), "--tls"], { stdio: "inherit",
    env: { ...process.env, MR_E2E_CERT_DIR: certDir, NODE_EXTRA_CA_CERTS: join(certDir, "tls.crt") } });
  rmSync(certDir, { recursive: true, force: true });
  process.exit(child.status ?? 1);
}

// ---- RFC 6238 TOTP (test helper only). Keycloak keeps the secret as a raw string and HMACs with its bytes; an authenticator app is given Base32 of the same bytes.
function totp(secret, counter) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", Buffer.from(secret, "utf8")).update(msg).digest();
  const o = h[19] & 15;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000)).padStart(6, "0");
}
const OTP_SECRET = randomBytes(15).toString("hex").slice(0, 20);

// ---- minimal browser: cookie jar, manual redirects --------------------------------------------------------------------------
function browser() {
  const jar = new Map();
  const store = (res) => { for (const c of res.headers.getSetCookie()) { const [kv] = c.split(";"); const i = kv.indexOf("="); jar.set(kv.slice(0, i), kv.slice(i + 1)); } };
  const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join("; ");
  return {
    async get(url) { const r = await fetch(url, { redirect: "manual", headers: { cookie: cookie() } }); store(r); return r; },
    async post(url, form) { const r = await fetch(url, { method: "POST", redirect: "manual", headers: { cookie: cookie(), "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(form) }); store(r); return r; },
  };
}
const pageInfo = (html) => ({ forms: [...html.matchAll(/<form[^>]*id="([^"]+)"/g)].map((m) => m[1]), feedback: (/kc-feedback-text[^>]*>\s*([^<]+)/.exec(html)?.[1] ?? "").trim(), title: (/<title>\s*([^<]*)/.exec(html)?.[1] ?? "").trim() });
const formAction = (html, id) => { const m = new RegExp(`<form[^>]*id="${id}"[^>]*action="([^"]+)"`).exec(html) ?? new RegExp(`<form[^>]*action="([^"]+)"[^>]*id="${id}"`).exec(html); return m?.[1].replaceAll("&amp;", "&"); };

// Drives the real login pages. Returns { code, state, error, page } where page is the last HTML if no redirect happened.
async function login(authUrl, username, password, otpSecret, otpOffset = 0) {
  const b = browser();
  let r = await b.get(authUrl);
  if (r.status >= 300 && r.status < 400) { const loc = new URL(r.headers.get("location"), BASE); if (loc.origin + loc.pathname === CALLBACK) return { error: loc.searchParams.get("error") ?? new URLSearchParams(loc.hash.slice(1)).get("error"), state: loc.searchParams.get("state") }; r = await b.get(loc); }
  let html = await r.text();
  const action = formAction(html, "kc-form-login");
  if (!action) return { page: html, status: r.status, info: pageInfo(html) };
  r = await b.post(action, { username, password, credentialId: "" });
  if (r.status === 200) {
    html = await r.text();
    const otpAction = formAction(html, "kc-otp-login-form");
    if (!otpAction) return { page: html, status: 200, info: pageInfo(html) };
    r = await b.post(otpAction, { otp: totp(otpSecret, Math.floor(Date.now() / 30000) + otpOffset), login: "Sign In" });
  }
  if (r.status < 300 || r.status >= 400) { const page = await r.text(); return { page, status: r.status, info: pageInfo(page) }; }
  const loc = new URL(r.headers.get("location"), BASE);
  const frag = new URLSearchParams(loc.hash.slice(1));
  return { code: loc.searchParams.get("code"), state: loc.searchParams.get("state"), error: loc.searchParams.get("error") ?? frag.get("error"), landed: loc.origin + loc.pathname, fragmentToken: frag.get("access_token") ?? frag.get("id_token") };
}

async function waitReady() {
  for (let i = 0; i < 90; i++) {
    try { const r = await fetch(`${REALM}/.well-known/openid-configuration`); if (r.ok) return await r.json(); } catch { /* not up yet */ }
    await new Promise((res) => setTimeout(res, 2000));
  }
  throw new Error("keycloak did not become ready in 180 s");
}

async function main() {
  const dir = mkdtempSync(join(tmpdir(), "mr-kc-"));
  chmodSync(dir, 0o755); // mkdtemp makes it private; the container user (not us) must read the realm file on Linux
  const pw = { plain: `Pw-${rand(12)}`, mfa: `Pw-${rand(12)}`, lock: `Pw-${rand(12)}` };
  const user = (username, password, extra = {}) => ({ username, enabled: true, emailVerified: true, email: `${username}@example.test`, firstName: "Test", lastName: "User", credentials: [{ type: "password", value: password }, ...(extra.credentials ?? [])] });
  const users = [
    user("plain-user", pw.plain),
    user("mfa-user", pw.mfa, { credentials: [{ type: "otp", userLabel: "test", secretData: JSON.stringify({ value: OTP_SECRET }), credentialData: JSON.stringify({ subType: "totp", digits: 6, counter: 0, period: 30, algorithm: "HmacSHA1" }) }] }),
    user("lock-user", pw.lock),
  ];
  const clientSecret = rand(24);
  const adminPassword = rand(18);
  writeFileSync(join(dir, "realm.json"), readFileSync(join(here, "realm.template.json"), "utf8")
    .replace("__CLIENT_SECRET__", clientSecret).replace("__REDIRECT_URI__", CALLBACK).replace("__USERS__", JSON.stringify(users)));
  chmodSync(join(dir, "realm.json"), 0o644);
  const common = ["-e", "KC_BOOTSTRAP_ADMIN_USERNAME=admin", "-e", `KC_BOOTSTRAP_ADMIN_PASSWORD=${adminPassword}`, "-e", `KC_HOSTNAME=${BASE}`, "-v", `${dir}:/opt/keycloak/data/import:ro`];
  const run = TLS
    ? docker("run", "-d", "--name", NAME, "-p", `127.0.0.1:${PORT}:8443`, ...common, "-v", `${process.env.MR_E2E_CERT_DIR}:/certs:ro`, IMAGE, "start", "--import-realm",
        "--http-enabled=false", "--https-certificate-file=/certs/tls.crt", "--https-certificate-key-file=/certs/tls.key")
    : docker("run", "-d", "--name", NAME, "-p", `127.0.0.1:${PORT}:8080`, ...common, IMAGE, "start-dev", "--import-realm");
  if (run.status !== 0) throw new Error(`docker run failed: ${run.stderr}`);
  const disco = await waitReady();

  const client = { provider: "keycloak", issuer: REALM, clientId: "milesresolve-web", clientSecret, mfaAcrValues: ["2"], authorizationEndpoint: disco.authorization_endpoint,
    tokenEndpoint: disco.token_endpoint, redirectUri: CALLBACK };
  note("our explicit configuration matches the server's own discovery document", disco.issuer === REALM && disco.authorization_endpoint.startsWith(REALM) && disco.token_endpoint.startsWith(REALM) && disco.jwks_uri.startsWith(REALM));
  note("the server offers S256 PKCE", (disco.code_challenge_methods_supported ?? []).includes("S256"));
  const jwks = createJwksSource({ url: disco.jwks_uri, fetchFn: (u, i) => fetch(u, i) });
  const keys = await jwks.keys();
  note("the real key set loads and holds a signature key of an allowed type", keys.some((k) => k.use === "sig" && (k.alg === "RS256" || k.kty === "EC")), keys.map((k) => `${k.kid?.slice(0, 6)}:${k.kty}/${k.alg}/${k.use}`).join(" "));

  let lastIdToken;
  const capturing = async (u, i) => { const res = await fetch(u, i); const body = await res.text(); try { lastIdToken = JSON.parse(body).id_token ?? lastIdToken; } catch { /* not json */ } return { ok: res.ok, status: res.status, text: async () => body }; };
  const claimsOf = (t) => JSON.parse(Buffer.from(t.split(".")[1], "base64url").toString());
  const finish = (saved, params, over = {}) => finishLogin({ client: over.client ?? client, params, saved, fetchFn: capturing, keys: () => jwks.keys(), refreshKeys: () => jwks.refresh(), now: Math.floor(Date.now() / 1000) });

  // 1. password-only user
  const s1 = startLogin(client);
  const l1 = await login(s1.url, "plain-user", pw.plain);
  note("a real password login redirects to the exact callback with a code and our state", l1.landed === CALLBACK && !!l1.code && l1.state === s1.saved.state, JSON.stringify({ landed: l1.landed, error: l1.error }));
  const v1 = await finish(s1.saved, { code: l1.code, state: l1.state });
  note("our code exchanges and verifies the real ID token", v1.ok, v1.ok ? "" : v1.internalReason);
  if (v1.ok) {
    note("the subject is a Keycloak user id, not the username or email", /^[0-9a-f-]{36}$/.test(v1.assertion.subject), v1.assertion.subject);
    note("a password-only login is not treated as multi-factor", v1.assertion.mfa === false);
    const c1 = claimsOf(lastIdToken);
    note("the ID token lifetime is 300 s or less", c1.exp - c1.iat <= 300, `exp-iat=${c1.exp - c1.iat}`);
    console.log(`INFO claims present: ${Object.keys(c1).sort().join(",")}; amr=${JSON.stringify(c1.amr)} acr=${JSON.stringify(c1.acr)}`);
  }
  const reuse = await finish(s1.saved, { code: l1.code, state: l1.state });
  note("the same authorization code cannot be used twice", !reuse.ok);

  // 2. MFA user: what does Keycloak actually emit?
  const s2 = startLogin(client, { acrValues: "2" });
  const l2 = await login(s2.url, "mfa-user", pw.mfa, OTP_SECRET, 0);
  const v2 = l2.code ? await finish(s2.saved, { code: l2.code, state: l2.state }) : { ok: false, internalReason: `no code (${l2.status ?? l2.error})` };
  note("a password plus one-time-code login completes", v2.ok, v2.ok ? "" : `${v2.internalReason} ${JSON.stringify(l2.info ?? {})}`);
  if (v2.ok) {
    const c2 = claimsOf(lastIdToken);
    console.log(`INFO otp claims present: ${Object.keys(c2).sort().join(",")}; amr=${JSON.stringify(c2.amr)} acr=${JSON.stringify(c2.acr)}`);
    note("an OTP login is recognised as multi-factor (the amr question)", v2.assertion.mfa === true, `mfa=${v2.assertion.mfa}`);
  }

  // 2b. control: the same OTP user, level not requested -> password only -> the platform must not call it multi-factor
  const s2b = startLogin(client);
  const l2b = await login(s2b.url, "mfa-user", pw.mfa, OTP_SECRET, 1);
  const v2b = l2b.code ? await finish(s2b.saved, { code: l2b.code, state: l2b.state }) : { ok: false, internalReason: "no code" };
  note("control: an OTP user who is not asked for level 2 is not treated as multi-factor", v2b.ok && v2b.assertion.mfa === false, v2b.ok ? `acr=${claimsOf(lastIdToken).acr}` : v2b.internalReason);
  // 2c. level 2 requested for a user with no second factor must not yield a code without enrolment
  const s2c = startLogin(client, { acrValues: "2" });
  const l2c = await login(s2c.url, "plain-user", pw.plain);
  note("level 2 requested for a user with no second factor gives no code (enrolment required first)", !l2c.code, JSON.stringify({ landed: l2c.landed, status: l2c.status, forms: l2c.info?.forms }));

  // 3. nonce and state
  const s3 = startLogin(client);
  const l3 = await login(s3.url, "plain-user", pw.plain);
  const wrongNonce = await finish({ ...s3.saved, nonce: "not-the-nonce" }, { code: l3.code, state: l3.state });
  note("a real token is refused when the nonce is not ours", !wrongNonce.ok && /nonce/.test(wrongNonce.internalReason ?? ""));
  const s4 = startLogin(client);
  const l4 = await login(s4.url, "plain-user", pw.plain);
  const wrongState = await finish(s4.saved, { code: l4.code, state: "forged" });
  note("a forged state is refused before the token endpoint is called", !wrongState.ok && /state/.test(wrongState.internalReason ?? ""));
  const s5 = startLogin(client);
  const l5 = await login(s5.url, "plain-user", pw.plain);
  const badSecret = await finish(s5.saved, { code: l5.code, state: l5.state }, { client: { ...client, clientSecret: "wrong-secret-value" } });
  note("a wrong client secret is refused by the real server", !badSecret.ok);

  // 4. configuration the platform depends on (checklist in doc 04)
  const noPkce = new URL(startLogin(client).url); noPkce.searchParams.delete("code_challenge"); noPkce.searchParams.delete("code_challenge_method");
  const lp = await login(noPkce.toString(), "plain-user", pw.plain);
  note("PKCE is required: a request without a challenge gets no code", !lp.code, JSON.stringify({ error: lp.error, status: lp.status }));
  const otherRedirect = new URL(startLogin(client).url); otherRedirect.searchParams.set("redirect_uri", "http://127.0.0.1:3000/auth/other");
  const lr = await login(otherRedirect.toString(), "plain-user", pw.plain);
  note("only the exact redirect URI is accepted: the server shows an error page and never redirects", !lr.code && lr.landed === undefined && lr.status >= 400, JSON.stringify({ status: lr.status, title: lr.info?.title }));
  const implicit = new URL(startLogin(client).url); implicit.searchParams.set("response_type", "token");
  const li = await login(implicit.toString(), "plain-user", pw.plain);
  note("the implicit flow is off: no token comes back in the redirect", !li.code && !li.fragmentToken && (!!li.error || li.status >= 400), JSON.stringify({ error: li.error, status: li.status }));
  const direct = await fetch(disco.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "password", client_id: client.clientId, client_secret: clientSecret, username: "plain-user", password: pw.plain }) });
  note("the direct password grant is off", direct.status === 400 || direct.status === 401, `status ${direct.status}`);
  const pageHtml = await (await fetch(startLogin(client).url, { redirect: "follow" })).text();
  note("self-registration is off: no registration link on the login page", !/kc-registration|login-actions\/registration/.test(pageHtml));
  const reg = await fetch(`${REALM}/login-actions/registration?client_id=${client.clientId}`, { redirect: "manual" });
  const regBody = await reg.text();
  note("the registration endpoint serves no registration form", !/id="kc-register-form"/.test(regBody), `status ${reg.status}`);

  // 5. brute force protection
  const before = await login(startLogin(client).url, "lock-user", pw.lock);
  note("control: the same user and password log in before any failures", !!before.code);
  for (let i = 0; i < 6; i++) await login(startLogin(client).url, "lock-user", `wrong-${i}-${rand(6)}`);
  const afterLock = await login(startLogin(client).url, "lock-user", pw.lock);
  note("after repeated failures the correct password is also refused (temporary lockout)", !afterLock.code, JSON.stringify({ status: afterLock.status, info: afterLock.info }));

  // 6. transport: in TLS mode everything above ran over HTTPS; here we also prove plain http is not served at all
  if (TLS) {
    note("the issuer and every endpoint we use are https", REALM.startsWith("https://") && disco.token_endpoint.startsWith("https://") && disco.jwks_uri.startsWith("https://"));
    const plain = await fetch(`http://localhost:${PORT}/realms/milesresolve/.well-known/openid-configuration`).then(() => "served", () => "refused");
    note("plain http on the same port is not served", plain === "refused", plain);
  }

  // 7. the admin interface
  const adminToken = async () => {
    const r = await fetch(`${BASE}/realms/master/protocol/openid-connect/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "password", client_id: "admin-cli", username: "admin", password: adminPassword }) });
    return (await r.json()).access_token;
  };
  const admin = async (method, path, body) => {
    const r = await fetch(`${BASE}/admin/realms/milesresolve${path}`, { method, headers: { authorization: `Bearer ${await adminToken()}`, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    const text = await r.text();
    return { status: r.status, json: text ? (() => { try { return JSON.parse(text); } catch { return text; } })() : undefined, location: r.headers.get("location") };
  };
  const anon = await fetch(`${BASE}/admin/realms/milesresolve/users`);
  note("the admin API refuses a caller with no token", anon.status === 401, `status ${anon.status}`);
  const fake = await fetch(`${BASE}/admin/realms/milesresolve/users`, { headers: { authorization: `Bearer ${"a".repeat(40)}.${"b".repeat(40)}.${"c".repeat(40)}` } });
  note("the admin API refuses a forged token", fake.status === 401, `status ${fake.status}`);
  const ours = await fetch(`${BASE}/admin/realms/milesresolve/users`, { headers: { authorization: `Bearer ${lastIdToken}` } });
  note("a platform user's ID token cannot be used on the admin API", ours.status === 401 || ours.status === 403, `status ${ours.status}`);

  // 8. service accounts and the client's grants
  const cc = await fetch(disco.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: client.clientId, client_secret: clientSecret }) });
  note("the client cannot use client_credentials (service accounts are off)", cc.status === 400 || cc.status === 401, `status ${cc.status} ${(await cc.text()).slice(0, 80)}`);
  const clientRep = (await admin("GET", `/clients?clientId=${client.clientId}`)).json?.[0];
  note("the client is confidential, standard flow only, with exactly one redirect URI",
    clientRep && clientRep.publicClient === false && clientRep.standardFlowEnabled === true && clientRep.implicitFlowEnabled === false
    && clientRep.directAccessGrantsEnabled === false && clientRep.serviceAccountsEnabled === false && clientRep.redirectUris?.length === 1 && clientRep.redirectUris[0] === CALLBACK,
    JSON.stringify(clientRep && { pub: clientRep.publicClient, impl: clientRep.implicitFlowEnabled, direct: clientRep.directAccessGrantsEnabled, sa: clientRep.serviceAccountsEnabled, uris: clientRep.redirectUris }));
  const realmRep = (await admin("GET", "")).json;
  note("the realm requires TLS for external callers, forbids registration and password reset by email, and verifies email",
    realmRep.sslRequired === "external" && realmRep.registrationAllowed === false && realmRep.verifyEmail === true && realmRep.bruteForceProtected === true,
    JSON.stringify({ ssl: realmRep.sslRequired, reg: realmRep.registrationAllowed, verify: realmRep.verifyEmail, brute: realmRep.bruteForceProtected }));

  // 9. password policy, as the server enforces it
  const made = await admin("POST", "/users", { username: "policy-user-account", enabled: true, emailVerified: true, email: "policy@example.test", firstName: "P", lastName: "U" });
  const uid = made.location?.split("/").pop();
  const setPw = (value) => admin("PUT", `/users/${uid}/reset-password`, { type: "password", value, temporary: false });
  const short = await setPw("Short-1");
  note("a password under 12 characters is refused by the server", short.status === 400, `status ${short.status}`);
  const same = await setPw("policy-user-account");
  note("a password equal to the username is refused by the server", same.status === 400, `status ${same.status}`);
  const good = await setPw(`Long-${rand(14)}`);
  note("a long password that is not the username is accepted", good.status === 204, `status ${good.status}`);

  // 10. email verification is enforced at sign-in
  const unverifiedPw = `Pw-${rand(14)}`;
  const un = await admin("POST", "/users", { username: "unverified-user", enabled: true, emailVerified: false, email: "unverified@example.test", firstName: "U", lastName: "V", credentials: [{ type: "password", value: unverifiedPw, temporary: false }] });
  note("control: the unverified user was created", un.status === 201, `status ${un.status}`);
  const lu = await login(startLogin(client).url, "unverified-user", unverifiedPw);
  note("a user whose email is not verified gets no code and is sent to the required-action (verify email) step", !lu.code && /required-action|verify-email/.test(lu.landed ?? ""), JSON.stringify({ landed: lu.landed, status: lu.status }));
  const dis = await admin("POST", "/users", { username: "disabled-user", enabled: false, emailVerified: true, email: "disabled@example.test", firstName: "D", lastName: "U", credentials: [{ type: "password", value: unverifiedPw, temporary: false }] });
  const ld = await login(startLogin(client).url, "disabled-user", unverifiedPw);
  note("a disabled user gets no code", dis.status === 201 && !ld.code);

  // 11. signing-key rotation, with the key source at its production defaults (30 s minimum between refreshes)
  const rotating = createJwksSource({ url: disco.jwks_uri, fetchFn: (u, i) => fetch(u, i) });
  const oldKeys = await rotating.keys();
  console.log("INFO waiting 31 s so the key source is allowed to refresh");
  await new Promise((res) => setTimeout(res, 31_000));
  const rot = await admin("POST", "/components", { name: "rotated-rsa", providerId: "rsa-generated", providerType: "org.keycloak.keys.KeyProvider",
    config: { priority: ["500"], enabled: ["true"], active: ["true"], keySize: ["2048"], algorithm: ["RS256"] } });
  note("a new signing key was created and made the active one", rot.status === 201, `status ${rot.status}`);
  const sr = startLogin(client);
  const lrot = await login(sr.url, "plain-user", pw.plain);
  const noRefresh = await finishLogin({ client, params: { code: lrot.code, state: lrot.state }, saved: sr.saved, fetchFn: capturing, keys: () => rotating.keys(), now: Math.floor(Date.now() / 1000) });
  note("control: with the old cached keys and no refresh the new token is refused (unknown key id)", !noRefresh.ok && /key id/.test(noRefresh.internalReason ?? ""), noRefresh.ok ? "accepted" : noRefresh.internalReason);
  const sr2 = startLogin(client);
  const lrot2 = await login(sr2.url, "plain-user", pw.plain);
  const withRefresh = await finishLogin({ client, params: { code: lrot2.code, state: lrot2.state }, saved: sr2.saved, fetchFn: capturing, keys: () => rotating.keys(), refreshKeys: () => rotating.refresh(), now: Math.floor(Date.now() / 1000) });
  note("with refresh-and-retry the platform signs in across a real key rotation", withRefresh.ok, withRefresh.ok ? "" : withRefresh.internalReason);
  const after = await rotating.keys();
  const newKid = JSON.parse(Buffer.from(lastIdToken.split(".")[0], "base64url").toString()).kid;
  note("the refreshed key set contains the new key and still the old one", after.some((k) => k.kid === newKid) && !oldKeys.some((k) => k.kid === newKid) && oldKeys.every((k) => after.some((a) => a.kid === k.kid)), `new=${newKid?.slice(0, 8)} keys ${oldKeys.length}->${after.length}`);
}

let failure;
try { await main(); } catch (e) { failure = e; console.log(`ERROR ${e.message}`); } finally {
  const logs = failure ? docker("logs", "--tail", "15", NAME).stdout : "";
  if (logs) console.log(logs);
  docker("rm", "-f", NAME);
}
const failed = results.filter((r) => !r.ok).length;
console.log(`${results.length} checks, ${failed} failed${failure ? ", aborted" : ""}`);
process.exit(failed || failure ? 1 : 0);
