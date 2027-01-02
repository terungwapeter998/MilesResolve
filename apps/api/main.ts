// The public API process (Phase 29). Separate from intake and the console, with its own limits. Serve it behind TLS.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createTlsServer } from "node:https";
import { createLimiter } from "../../modules/interaction/api/index.ts";
import { createRecoveryGate } from "../../modules/reliability/api/index.ts";
import { adminServer, checkConfig, env, num, observability, pool, tokenMinter } from "../shared/runtime.ts";
import { instrument } from "../shared/telemetry.ts";
import { createApiHandler } from "./handler.ts";

checkConfig({ required: ["PGHOST", "PGDATABASE"], tokenKey: true,
  numbers: ["PGPORT", "MR_POOL_SIZE", "MR_MAX_PER_IP_PER_MINUTE", "MR_MAX_IN_FLIGHT", "MR_MAX_CONNECTIONS"] });
const { metrics, log } = observability("api");
const appPool = pool("mr_app"), ingressPool = pool("mr_ingress");
const handler = createApiHandler({
  appPool, ingress: ingressPool, mintToken: tokenMinter(), log,
  allow: createLimiter({ perMinute: num("MR_MAX_PER_IP_PER_MINUTE", 600) }),
  trustProxy: env("MR_TRUST_PROXY", "0") === "1",
});
// after a restore, keys revoked since the backup are live again, so nothing is answered until the hold is released
const held = createRecoveryGate(appPool, { onError: () => log("recovery.gate_failed") });
const gated: typeof handler = async (req, res) => {
  if (await held()) return void res.writeHead(503, { "retry-after": "300" }).end();
  return handler(req, res);
};
const measured = instrument("api", gated, { metrics, log }, num("MR_MAX_IN_FLIGHT", 100));
const cert = process.env.MR_TLS_CERT_FILE, key = process.env.MR_TLS_KEY_FILE;
const server = cert && key ? createTlsServer({ cert: readFileSync(cert), key: readFileSync(key) }, measured) : createServer(measured);
server.requestTimeout = 15_000;
server.headersTimeout = 5_000;
server.maxConnections = num("MR_MAX_CONNECTIONS", 500);
const admin = adminServer(metrics.render, async () => {
  const { rows } = await ingressPool.query(`SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'app' AND p.proname = 'api_authenticate'`);
  if (rows.length === 0) throw new Error("schema is older than this code");
});
server.listen(Number(env("MR_PORT", "8090")), env("MR_HOST", "127.0.0.1"), () => {
  log("process.started", { port: (server.address() as { port: number }).port });
});

const stop = () => {
  admin.close();
  server.close(async () => { await Promise.all([appPool.end(), ingressPool.end()]); process.exit(0); });
  setTimeout(() => process.exit(1), 15_000).unref();
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
