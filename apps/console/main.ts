// The console process: sign-in (Phase 6) and the customer review and context interface. Not for the public internet without TLS.
// Configuration: deploy/README.md.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { mintTenantToken } from "../../libs/tenant-context/src/token.ts";
import { withTenant } from "../../libs/tenant-context/src/with-tenant.ts";
import { createAuthHandler, createJwksSource, createPgSessionReader, createPgSignInPorts, validateClient, type OidcClient }
  from "../../modules/identity-access/api/index.ts";
import { adminServer, env, observability, pool } from "../shared/runtime.ts";
import { createConsoleHandler } from "./api.ts";

const { metrics, log } = observability("console");
const appPool = pool("mr_app"), identityPool = pool("mr_identity");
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
  tenants: {
    // The token minted for the membership read is refused by the database for a suspended or unknown tenant, so that read
    // settles the tenant's state too.
    tenantState: async () => "active",
    membershipStatus: async (principalId, tenantId) =>
      (await read(tenantId, principalId, "SELECT status AS v FROM app.membership WHERE principal_id = $1")).rows[0]?.v,
    mintToken: mint,
  },
});

const server = createServer(createConsoleHandler({ appPool, auth, log }));
server.requestTimeout = 15_000;
server.headersTimeout = 5_000;
const admin = adminServer(metrics.render, () => appPool.query("SELECT 1"));
server.listen(Number(env("MR_PORT", "8081")), env("MR_HOST", "127.0.0.1"), () => {
  log("process.started", { port: (server.address() as { port: number }).port });
});
const stop = () => {
  admin.close();
  server.close(async () => { await Promise.all([appPool.end(), identityPool.end()]); process.exit(0); });
  setTimeout(() => process.exit(1), 15_000).unref();
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
