// The console process: sign-in (Phase 6) and the customer review and context interface. Not for the public internet without TLS.
// Configuration: deploy/README.md.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { mintTenantToken } from "../../libs/tenant-context/src/token.ts";
import { withTenant } from "../../libs/tenant-context/src/with-tenant.ts";
import { createAuthHandler, createJwksSource, createPgDirectory, createPgServiceCredentials, createPgSessionReader,
  createPgSignInPorts, validateClient, type OidcClient } from "../../modules/identity-access/api/index.ts";
import { adminServer, checkConfig, env, observability, pool } from "../shared/runtime.ts";
import { createConsoleHandler } from "./api.ts";
import { instrument } from "../shared/telemetry.ts";
import { createRecoveryGate } from "../../modules/reliability/api/index.ts";
import { withIdentityRoutes } from "./identity-routes.ts";

checkConfig({
  required: ["PGHOST", "PGDATABASE", "MR_OIDC_PROVIDER", "MR_OIDC_CLIENT_ID"], files: ["MR_OIDC_CLIENT_SECRET_FILE"],
  urls: ["MR_PUBLIC_URL", "MR_OIDC_ISSUER", "MR_OIDC_AUTHORIZATION_URL", "MR_OIDC_TOKEN_URL", "MR_OIDC_JWKS_URL"],
  numbers: ["PGPORT","MR_POOL_SIZE"], tokenKey: true,
});
const { metrics, log } = observability("console");
const appPool = pool("mr_app"), identityPool = pool("mr_identity"), contentPool = pool("mr_content");
const key = Buffer.from(readFileSync(env("MR_TOKEN_KEY_FILE"), "utf8").trim(), "hex");
const kid = env("MR_TOKEN_KID");
const mint = (tenantId: string, principalId: string, mfa = false) =>
  mintTenantToken({ tenantId, principalId, mfa, kid, key, now: Math.floor(Date.now() / 1000) });

const origin = new URL(env("MR_PUBLIC_URL")).origin;
const secondFactor = env("MR_OIDC_MFA_ACR", "2");
const client: OidcClient = {
  provider: env("MR_OIDC_PROVIDER"), issuer: env("MR_OIDC_ISSUER"), clientId: env("MR_OIDC_CLIENT_ID"),
  clientSecret: readFileSync(env("MR_OIDC_CLIENT_SECRET_FILE"), "utf8").trim(),
  authorizationEndpoint: env("MR_OIDC_AUTHORIZATION_URL"), tokenEndpoint: env("MR_OIDC_TOKEN_URL"),
  redirectUri: `${origin}/auth/callback`, mfaAcrValues: [secondFactor],
};
const problem = validateClient(client);
if (problem) throw new Error(problem);
const jwks = createJwksSource({ url: env("MR_OIDC_JWKS_URL"), fetchFn: fetch });
const identity = identityPool as unknown as Parameters<typeof createPgSignInPorts>[0];

// Both reads run as the application role inside the tenant, so a suspended or unknown tenant fails at the database.
const read = async (tenantId: string, principalId: string, sql: string) =>
  withTenant(appPool, mint(tenantId, principalId), async (tx) => (await tx.query(sql, [principalId])) as { rows: { v: string }[] });
const auth = createAuthHandler({
  trustProxy: env("MR_TRUST_PROXY", "0") === "1",
  client, allowedOrigin: origin, postLoginUrl: `${origin}/`, secureCookies: origin.startsWith("https:"), loginAcr: secondFactor,
  signIn: createPgSignInPorts(identity), sessions: createPgSessionReader(identity), fetchFn: fetch, keys: jwks.keys, refreshKeys: jwks.refresh,
  // Service credentials are accepted only when switched on, and only at POST /auth/service-token.
  ...(env("MR_SERVICE_CREDENTIALS", "0") === "1" ? { services: createPgServiceCredentials(identity) } : {}),
  tenants: {
    // The token minted for the membership read is refused by the database for a suspended or unknown tenant, so that read
    // settles the tenant's state too.
    tenantState: async () => "active",
    membershipStatus: async (principalId, tenantId) =>
      (await read(tenantId, principalId, "SELECT status AS v FROM app.membership WHERE principal_id = $1")).rows[0]?.v,
    mintToken: mint,
  },
});

const routes = withIdentityRoutes(createConsoleHandler({ appPool, contentPool, auth, log }),
  { appPool, directory: createPgDirectory(identity), provider: client.provider, log });
// After a restore, access revoked since the backup is back. Nobody is let in until the hold is released, unless the operator
// starts the console for that work with MR_CONSOLE_DURING_HOLD=1.
const held = env("MR_CONSOLE_DURING_HOLD", "0") === "1" ? async () => false
  : createRecoveryGate(appPool, { onError: () => log("recovery.gate_failed") });
const gated: typeof routes = async (req, res) => {
  if (await held()) return void res.writeHead(503, { "retry-after": "300" }).end("recovering\n");
  return routes(req, res);
};
const pages = instrument("console", gated, { metrics, log }, Number(env("MR_MAX_IN_FLIGHT", "200")));
// sign-in calls the identity provider: a slow one fills its own allowance, not the console's
const signIn = instrument("signin", gated, { metrics, log }, Number(env("MR_MAX_SIGNIN_IN_FLIGHT", "50")));
const server = createServer((req, res) => void (req.url?.startsWith("/auth/") ? signIn(req, res) : pages(req, res)));

// Emergency access and token replay, for the alert rules. Counted here because this process holds the identity role.
async function watchIdentity() {
  const { rows } = await identityPool.query(
    `SELECT (SELECT count(*) FROM identity.privileged_grant WHERE kind = 'break_glass' AND reviewed_at IS NULL)::int AS unreviewed,
       (SELECT count(*) FROM identity.privileged_grant WHERE kind = 'break_glass' AND revoked_at IS NULL AND expires_at > now())::int AS active,
       (SELECT count(*) FROM identity.security_log WHERE event_type = 'session.replay' AND occurred_at > now() - interval '1 hour')::int AS replays`);
  metrics.gauge("mr_break_glass_unreviewed", {}, rows[0].unreviewed);
  metrics.gauge("mr_break_glass_active", {}, rows[0].active);
  metrics.gauge("mr_session_replays_last_hour", {}, rows[0].replays);
}
const watch = () => void watchIdentity().catch(() => log("console.identity_watch_failed"));
watch();
setInterval(watch, 60_000).unref();
server.requestTimeout = 15_000;
server.headersTimeout = 5_000;
const admin = adminServer(metrics.render, () => appPool.query("SELECT 1 FROM platform.recovery_hold LIMIT 1"));
server.listen(Number(env("MR_PORT", "8081")), env("MR_HOST", "127.0.0.1"), () => {
  log("process.started", { port: (server.address() as { port: number }).port });
});
const stop = () => {
  admin.close();
  server.close(async () => { await Promise.all([appPool.end(), identityPool.end(), contentPool.end()]); process.exit(0); });
  setTimeout(() => process.exit(1), 15_000).unref();
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
