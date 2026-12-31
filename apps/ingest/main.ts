// The public intake process. Configuration: docs/engineering/phase-8/PHASE_8_OBSERVABILITY_AND_OPERATIONS_GUIDE.md.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createTlsServer } from "node:https";
import { createIngestHandler, createLimiter, ingest } from "../../modules/interaction/api/index.ts";
import { fileSecrets } from "../shared/secrets.ts";
import { CALLBACKS, createCallbackHandler } from "./callbacks.ts";
import { adminServer, checkConfig, env, num, observability, pool, tokenMinter } from "../shared/runtime.ts";

checkConfig({ required: ["PGHOST", "PGDATABASE", "MR_SECRETS_DIR"], tokenKey: true,
  numbers: ["PGPORT","MR_POOL_SIZE", "MR_MAX_PENDING_PER_TENANT", "MR_MAX_PER_IP_PER_MINUTE", "MR_MAX_IN_FLIGHT", "MR_MAX_CONNECTIONS"] });
const { metrics, log } = observability("ingest");
const ingressPool = pool("mr_ingress");
const deps = { ingressPool, mintToken: tokenMinter(), secrets: fileSecrets(env("MR_SECRETS_DIR")), log,
  maxPendingPerTenant: num("MR_MAX_PENDING_PER_TENANT", 100_000) };
const handler = createIngestHandler({
  ingest: (r) => ingest(deps, r), log,
  allow: createLimiter({ perMinute: num("MR_MAX_PER_IP_PER_MINUTE", 1200) }),
  maxInFlight: num("MR_MAX_IN_FLIGHT", 200),
});
// What receiving systems report back about actions sent to them (Phase 18): same process, same limits.
const callbacks = createCallbackHandler({
  ingressPool, mintToken: deps.mintToken, secrets: deps.secrets, log,
  allow: createLimiter({ perMinute: num("MR_MAX_PER_IP_PER_MINUTE", 1200) }),
  maxInFlight: num("MR_MAX_IN_FLIGHT", 200),
});
const route: typeof handler = (req, res) => (req.url?.startsWith(CALLBACKS) ? callbacks(req, res) : handler(req, res));
const cert = process.env.MR_TLS_CERT_FILE, key = process.env.MR_TLS_KEY_FILE;
const server = cert && key ? createTlsServer({ cert: readFileSync(cert), key: readFileSync(key) }, route) : createServer(route);
server.requestTimeout = 10_000; // slow senders are cut off
server.headersTimeout = 5_000;
server.maxConnections = num("MR_MAX_CONNECTIONS", 1000);
const admin = adminServer(metrics.render, () => ingressPool.query("SELECT 1"));
server.listen(Number(env("MR_PORT", "8080")), env("MR_HOST", "127.0.0.1"), () => {
  const port = (s: typeof server | typeof admin) => (s.address() as { port: number }).port;
  log("process.started", { port: port(server), adminPort: port(admin) });
});

const stop = () => {
  admin.close();
  server.close(async () => { await ingressPool.end(); process.exit(0); });
  setTimeout(() => process.exit(1), 15_000).unref();
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
