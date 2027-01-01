// The ledger process: seals captured records into the chain, signs checkpoints, verifies, reconciles and applies retention.
// It is separate from the worker so that the signing key lives in one place.
import { setTimeout as sleep } from "node:timers/promises";
import { chains, detectDiscrepancies, expireEvidence, ledgerStats, saveCheckpoint, sealWaiting, signCheckpoint, verifyChain }
  from "../../modules/evidence/api/index.ts";
import { withTenant } from "../../libs/tenant-context/src/with-tenant.ts";
import { adminServer, env, num, observability, pool, tokenMinter } from "../shared/runtime.ts";
import { anchor, anchored, anchoredTenants, publicKeys, signingKey } from "./keys.ts";
import { createHeartbeats } from "../shared/telemetry.ts";

const { metrics, log } = observability("ledger");
const maintenance = pool("mr_maintenance");
const appPool = pool("mr_app");
const mintToken = tokenMinter();
const keyDir = env("MR_LEDGER_KEY_DIR");
const anchorDir = env("MR_LEDGER_ANCHOR_DIR");
const idle = num("MR_LEDGER_IDLE_MS", 1000);
const signEvery = num("MR_LEDGER_CHECKPOINT_SECONDS", 60) * 1000;
const verifyEvery = num("MR_LEDGER_VERIFY_SECONDS", 3600) * 1000;
const reconcileEvery = num("MR_LEDGER_RECONCILE_SECONDS", 600) * 1000;

const stopping = new AbortController();
const beats = createHeartbeats();
const admin = adminServer(() => metrics.render() + beats.render(),
  () => maintenance.query("SELECT 1 FROM platform.recovery_hold LIMIT 1"), beats.stalled);
process.on("SIGTERM", () => stopping.abort());
process.on("SIGINT", () => stopping.abort());

const code = (error: unknown) => String((error as { code?: unknown }).code ?? "error").slice(0, 20);
const safely = async <T>(name: string, work: () => Promise<T>, otherwise: T): Promise<T> => {
  try { return await work(); } catch (error) { log(name, { code: code(error) }); return otherwise; }
};

let signingFailed = 0;
async function checkpoint() {
  let key;
  try {
    key = signingKey(keyDir);
  } catch {
    signingFailed = 1; // records are still sealed; they are just not yet vouched for outside the database
    return log("ledger.signing_key_unavailable");
  }
  signingFailed = 0;
  for (const c of await chains(maintenance)) {
    if (BigInt(c.signed) >= BigInt(c.seq)) continue;
    const made = { seq: c.seq, chain: c.chain, keyId: key.id, signature: signCheckpoint(key.key, c.tenant, c.seq, c.chain) };
    anchor(anchorDir, c.tenant, made); // outside first: an anchor without a row is harmless, the reverse is a finding
    await saveCheckpoint(maintenance, c.tenant, made);
  }
}

async function verifyAll() {
  const keys = publicKeys(`${keyDir}/public`);
  const tenants = new Set([...(await chains(maintenance)).map((c) => c.tenant), ...anchoredTenants(anchorDir)]);
  for (const tenant of tenants) {
    const found = await safely("ledger.verify_failed", () => verifyChain(maintenance, tenant, anchored(anchorDir, tenant), keys), []);
    if (found.length > 0) log("ledger.integrity_failure", { findings: found.length, first: found[0]!.kind });
  }
}

async function reconcile() {
  for (const { tenant } of await chains(maintenance)) {
    if (/^0{8}-/.test(tenant)) continue; // platform records have no workspace to reconcile
    await safely("ledger.reconcile_failed", () => withTenant(appPool, mintToken(tenant), async (tx) => {
      const opened = await detectDiscrepancies(tx);
      const erased = await expireEvidence(tx);
      if (opened + erased > 0) log("ledger.reconciled", { opened, erased });
    }), undefined);
  }
}

async function report() {
  metrics.clearGauges();
  for (const s of await ledgerStats(maintenance)) metrics.gauge(`mr_ledger_${s.metric}`, {}, s.n);
  metrics.gauge("mr_ledger_signing_unavailable", {}, signingFailed);
}

let nextSign = 0, nextVerify = 0, nextReconcile = 0, nextReport = 0;
const due = (at: number) => Date.now() >= at;
log("ledger.started");
beats.register("ledger", 900_000);
setInterval(() => {
  if (beats.stalled().length === 0) return;
  log("ledger.seal_failed", { code: "loop_stalled" });
  process.exit(1); // Docker restarts only what exits; sealing resumes where the chain ends
}, 60_000).unref();
while (!stopping.signal.aborted) {
  beats.beat("ledger");
  const sealed = await safely("ledger.seal_failed", () => sealWaiting(maintenance), 0);
  if (due(nextSign)) { nextSign = Date.now() + signEvery; await safely("ledger.checkpoint_failed", checkpoint, undefined); }
  if (due(nextVerify)) { nextVerify = Date.now() + verifyEvery; await safely("ledger.verify_failed", verifyAll, undefined); }
  if (due(nextReconcile)) { nextReconcile = Date.now() + reconcileEvery; await safely("ledger.reconcile_failed", reconcile, undefined); }
  if (due(nextReport)) { nextReport = Date.now() + 15_000; await safely("ledger.report_failed", report, undefined); }
  if (sealed === 0) await sleep(idle, undefined, { signal: stopping.signal }).catch(() => {});
}
admin.close();
await Promise.all([maintenance.end(), appPool.end()]);
