// The background process: delivers events, erases expired content, reports the backlog.
import { setTimeout as sleep } from "node:timers/promises";
import { relayOnce } from "../../libs/events/src/relay.ts";
import { purgeExpiredContent } from "../../modules/interaction/api/index.ts";
import { adminServer, num, observability, pool, tokenMinter } from "../shared/runtime.ts";
import { consumers } from "./consumers.ts";

const { metrics, log } = observability("worker");
const relayPool = pool("mr_relay"), appPool = pool("mr_app"), maintenance = pool("mr_maintenance");
const mintToken = tokenMinter();
const idle = num("MR_POLL_MS", 1000), housekeeping = num("MR_HOUSEKEEPING_MS", 60_000);
const stopping = new AbortController();
const admin = adminServer(metrics.render, () => relayPool.query("SELECT 1"));
process.on("SIGTERM", () => stopping.abort());
process.on("SIGINT", () => stopping.abort());

async function report() {
  const { rows } = await relayPool.query(
    `SELECT consumer, state, count(*)::int AS n, extract(epoch FROM now() - min(created_at))::int AS oldest
     FROM app.event_delivery WHERE state IN ('pending', 'parked') GROUP BY consumer, state`);
  metrics.clearGauges();
  for (const r of rows) {
    metrics.gauge("mr_backlog", { consumer: r.consumer, state: r.state }, r.n);
    metrics.gauge("mr_backlog_oldest_seconds", { consumer: r.consumer, state: r.state }, r.oldest);
  }
}

log("process.started", { consumers: consumers.length });
let nextHousekeeping = 0;
while (!stopping.signal.aborted) {
  let claimed = 0;
  try {
    claimed = (await relayOnce({ relayPool, appPool, mintToken, consumers, log })).claimed;
    if (Date.now() >= nextHousekeeping) {
      const erased = await purgeExpiredContent(maintenance);
      if (erased > 0) log("content.expired", { count: erased });
      await report();
      nextHousekeeping = Date.now() + housekeeping;
    }
  } catch (error) {
    log("worker.failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
  }
  if (claimed === 0) await sleep(idle, undefined, { signal: stopping.signal }).catch(() => {});
}
admin.close();
await Promise.all([relayPool.end(), appPool.end(), maintenance.end()]);
