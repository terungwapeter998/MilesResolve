// Measurement, not a test. Run by measure_events.py against a throwaway cluster. usage: node measure_events.mjs <port>
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { mintTenantToken } from "../../../libs/tenant-context/src/token.ts";
import { relayOnce } from "../../../libs/events/src/relay.ts";
import { createIngestHandler, ingest, signWebhook } from "../../../modules/interaction/api/index.ts";

const port = Number(process.argv[2]);
const KEY = Buffer.from(process.env.MR_TEST_KEY, "hex");
const tenants = ["aaaaaaaa-0000-0000-0000-000000000000", "bbbbbbbb-0000-0000-0000-000000000000"];
const secret = "m".repeat(32);
const pool = (user) => new pg.Pool({ host: "127.0.0.1", port, database: "mr", user, max: 16 });
const [ingressPool, appPool, relayPool, platform] = ["mr_ingress", "mr_app", "mr_relay", "mr_platform"].map(pool);
const mintToken = (tenantId) => mintTenantToken({ tenantId, kid: "k1", key: KEY, now: Math.floor(Date.now() / 1000) });
const pct = (xs, p) => xs.sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))].toFixed(1);

const connections = [];
for (const t of tenants) {
  connections.push((await platform.query("INSERT INTO app.inbound_connection (tenant_id, label, secret_ref, max_per_minute) VALUES ($1, 'm', 'm/x', 60000) RETURNING id", [t])).rows[0].id);
}
const server = createServer(createIngestHandler({ ingest: (r) => ingest({ ingressPool, mintToken, secrets: async () => [secret] }, r) }));
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const url = `http://127.0.0.1:${server.address().port}/ingest/v1/webhooks/`;

async function load(total, concurrency, bytes) {
  const times = [], statuses = {};
  let next = 0;
  const started = performance.now();
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < total) {
      const i = next++;
      const body = Buffer.from(JSON.stringify({ text: "x".repeat(bytes) }));
      const headers = { "content-type": "application/json", ...signWebhook({ secret, messageId: `msg-${randomUUID()}`, timestamp: Math.floor(Date.now() / 1000), body }) };
      const t = performance.now();
      const res = await fetch(url + connections[i % 10 === 0 ? 1 : 0], { method: "POST", headers, body }); // 9:1 tenant imbalance
      await res.arrayBuffer();
      times.push(performance.now() - t);
      statuses[res.status] = (statuses[res.status] ?? 0) + 1;
    }
  }));
  const seconds = (performance.now() - started) / 1000;
  console.log(`ingest n=${total} concurrency=${concurrency} body=${bytes}B: ${(total / seconds).toFixed(0)}/s p50=${pct(times, 50)} p95=${pct(times, 95)} p99=${pct(times, 99)} ms statuses=${JSON.stringify(statuses)}`);
}

async function drain(workers) {
  let done = 0;
  const claims = [];
  const started = performance.now();
  const consumers = [{ name: "test.recorder", accepts: { "interaction.received": [1] }, handle: async () => {} }];
  const timedRelayPool = { query: async (text, v) => {
    const t = performance.now();
    const r = await relayPool.query(text, v);
    if (text.includes("events.claim")) claims.push(performance.now() - t);
    return r;
  } };
  await Promise.all(Array.from({ length: workers }, async () => {
    for (;;) {
      const r = await relayOnce({ relayPool: timedRelayPool, appPool, mintToken, consumers, batch: 50, perTenant: 25 });
      done += r.processed;
      if (r.claimed === 0) return;
    }
  }));
  const seconds = (performance.now() - started) / 1000;
  console.log(`deliver relays=${workers}: ${done} in ${seconds.toFixed(1)}s = ${(done / seconds).toFixed(0)}/s, claim p50=${pct(claims, 50)} p95=${pct(claims, 95)} ms`);
}

await load(1000, 1, 200);
await drain(1);
await load(3000, 16, 200);
await drain(4);
await load(200, 16, 200000);
await load(5000, 16, 200);
await drain(4);
server.close();
await Promise.all([ingressPool, appPool, relayPool, platform].map((p) => p.end()));
