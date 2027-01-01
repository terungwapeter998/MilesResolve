// Billing jobs. Subscriptions, periods and invoices move whether or not a provider is configured; payments need one.
// Keys are files in MR_PAYMENT_SECRETS_DIR: paystack (secret key), stripe (secret key), stripe-webhook (signing secret).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ageDebts, applyEvents, detect, processRequests, PROVIDER_FACTORIES, publishWaiting, reconcilePayments, remind, rollPeriods,
  sendNotices, waitingWorkspaces, type Deps, type Provider, type ProviderName } from "../../modules/commercial/api/index.ts";
import { withTenant, type Pool } from "../../libs/tenant-context/src/with-tenant.ts";

interface Client { query(text: string, params?: unknown[]): Promise<unknown>; release(err?: unknown): void }
export function createCommercialRunner(o: {
  maintenance: { query(text: string, params?: unknown[]): Promise<unknown>; connect(): Promise<unknown> };
  appPool: Pool; mintToken(tenant: string): string; noticeUrl: string | undefined;
  secretsDir: string | undefined; returnUrl: string; log: Deps["log"];
}) {
  const read = (name: string): string | undefined => {
    if (!o.secretsDir) return undefined;
    try { return readFileSync(join(o.secretsDir, name), "utf8").trim() || undefined; } catch { return undefined; }
  };
  const providers = new Map<ProviderName, Provider>();
  for (const name of Object.keys(PROVIDER_FACTORIES) as ProviderName[]) {
    const key = read(name);
    if (key) providers.set(name, PROVIDER_FACTORIES[name](key));
  }
  const deps: Deps = {
    db: o.maintenance, providers, returnUrl: o.returnUrl, log: o.log,
    async signingSecrets(provider) {
      const secret = read(provider === "stripe" ? "stripe-webhook" : "paystack");
      return secret ? [secret] : [];
    },
    async transaction(work) {
      const client = (await o.maintenance.connect()) as Client;
      let broken: unknown;
      try {
        await client.query("BEGIN");
        const out = await work(client);
        await client.query("COMMIT");
        return out;
      } catch (error) {
        await client.query("ROLLBACK").catch((e) => { broken = e; });
        throw error;
      } finally {
        client.release(broken);
      }
    },
  };
  let nextSlow = 0;
  return async (): Promise<number> => {
    let done = await processRequests(deps) + await applyEvents(deps);
    for (const tenant of await waitingWorkspaces(o.maintenance)) {
      // one workspace that cannot be acted for (suspended, terminated) does not stop the others
      done += await withTenant(o.appPool, o.mintToken(tenant), (tx) => publishWaiting(tx)).catch(() => {
        o.log("commercial.publish_failed");
        return 0;
      });
    }
    const key = read("notice-key");
    if (o.noticeUrl && key) done += await sendNotices(o.maintenance, { url: o.noticeUrl, key });
    if (Date.now() >= nextSlow) {
      nextSlow = Date.now() + 60_000;
      await reconcilePayments(deps);
      await rollPeriods(deps);
      await ageDebts(deps);
      await remind(deps);
      await detect(deps);
    }
    return done;
  };
}
