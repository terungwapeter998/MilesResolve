// The public intake process. Configuration: docs/engineering/phase-8/PHASE_8_OBSERVABILITY_AND_OPERATIONS_GUIDE.md.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createServer as createTlsServer } from "node:https";
import { createIngestHandler, createLimiter, ingest } from "../../modules/interaction/api/index.ts";
import { fileSecrets } from "../shared/secrets.ts";
import { createProviderWebhookHandler, PROVIDERS } from "../../modules/integration/api/index.ts";
import { CALLBACKS, createCallbackHandler } from "./callbacks.ts";
import { CHAT, createChatHandler } from "./chat.ts";
import { createReceiptHandler, RECEIPTS } from "./receipts.ts";
import { createPaymentHandler, PAYMENTS } from "./payments.ts";
import { createVoiceHandler, VOICE } from "./voice.ts";
import { instrument } from "../shared/telemetry.ts";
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
// What connected providers report (Phase 22), checked against each provider's own signature.
const providerHooks = createProviderWebhookHandler({
  ingressPool, mintToken: deps.mintToken, secrets: deps.secrets, log,
  allow: createLimiter({ perMinute: num("MR_MAX_PER_IP_PER_MINUTE", 1200) }),
  maxInFlight: num("MR_MAX_IN_FLIGHT", 200),
});
// Web chat by an agent's invitation (Phase 24).
const chat = createChatHandler({
  ingressPool, mintToken: deps.mintToken, log,
  allow: createLimiter({ perMinute: num("MR_MAX_PER_IP_PER_MINUTE", 1200) }),
  maxInFlight: num("MR_MAX_IN_FLIGHT", 200),
});
// Delivery and read reports from the gateways that carry replies (Phase 24).
const receipts = createReceiptHandler({
  ingressPool, mintToken: deps.mintToken, secrets: deps.secrets, log,
  allow: createLimiter({ perMinute: num("MR_MAX_PER_IP_PER_MINUTE", 1200) }),
  maxInFlight: num("MR_MAX_IN_FLIGHT", 200),
});
// Payment providers' notices (Phase 28): filed here, verified by the worker.
const payments = createPaymentHandler({
  ingressPool, log,
  allow: createLimiter({ perMinute: num("MR_MAX_PER_IP_PER_MINUTE", 1200) }),
  maxInFlight: num("MR_MAX_IN_FLIGHT", 200),
});
// A telephone carrier's webhooks (MR-VCE Phase 3). Off unless both the public address and the credentials are named.
const voice = createVoiceHandler({
  ingress: ingressPool, log, publicUrl: process.env.MR_VOICE_PUBLIC_URL?.replace(/\/+$/, "") || undefined,
  mediaUrl: process.env.MR_VOICE_MEDIA_URL || undefined,
  secrets: process.env.MR_VOICE_SECRETS_DIR ? fileSecrets(process.env.MR_VOICE_SECRETS_DIR) : async () => [],
  allow: createLimiter({ perMinute: num("MR_MAX_PER_IP_PER_MINUTE", 1200) }),
  maxInFlight: num("MR_MAX_IN_FLIGHT", 200),
});
const route: typeof handler = (req, res) => (req.url?.startsWith(VOICE) ? voice(req, res)
  : req.url === CHAT || req.url?.startsWith(`${CHAT}/`) ? chat(req, res)
  : req.url?.startsWith(RECEIPTS) ? receipts(req, res)
  : req.url?.startsWith(PAYMENTS) ? payments(req, res)
  : req.url?.startsWith(CALLBACKS) ? callbacks(req, res)
  : req.url?.startsWith(PROVIDERS) ? providerHooks(req, res) : handler(req, res));
const cert = process.env.MR_TLS_CERT_FILE, key = process.env.MR_TLS_KEY_FILE;
const measured = instrument("intake", route as Parameters<typeof instrument>[1], { metrics, log }, num("MR_MAX_CONNECTIONS", 1000));
const server = cert && key ? createTlsServer({ cert: readFileSync(cert), key: readFileSync(key) }, measured) : createServer(measured);
server.requestTimeout = 10_000; // slow senders are cut off
server.headersTimeout = 5_000;
server.maxConnections = num("MR_MAX_CONNECTIONS", 1000);
// ready only when the database answers and has the current schema; asked of the catalogue, which needs no extra privilege
const admin = adminServer(metrics.render, async () => {
  const { rows } = await ingressPool.query(`SELECT 1 FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'platform' AND c.relname = 'recovery_hold'`);
  if (rows.length === 0) throw new Error("schema is older than this code");
});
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
