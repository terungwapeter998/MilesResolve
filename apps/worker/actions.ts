// Sends what has been approved. Claim and commit, send once, record. Off unless a directory of destination secrets is given.
import { signWebhook } from "../../modules/interaction/api/index.ts";
import { claimNext, classify, deliver, finish, sweep, type Delivery, type Sent } from "../../modules/execution/api/index.ts";
import { withTenant, type Pool } from "../../libs/tenant-context/src/with-tenant.ts";

export interface ActionDeps {
  appPool: Pool;
  maintenance: { query(text: string): Promise<{ rows: unknown[] }> };
  mintToken: (tenantId: string) => string;
  secrets: (ref: string) => Promise<string[]>;
  log: (event: string, fields?: Record<string, string | number>) => void;
  send?: (d: Delivery) => Promise<Sent>;
  now?: () => number;
}

export function createActionRunner(deps: ActionDeps) {
  const send = deps.send ?? deliver;
  async function one(tenant: string): Promise<boolean> {
    const inTenant = <T>(work: Parameters<typeof withTenant<T>>[2]) => withTenant(deps.appPool, deps.mintToken(tenant), work);
    await inTenant(sweep);
    const claimed = await inTenant(claimNext);
    if (claimed === null) return false;
    if (claimed === "refused") {
      deps.log("action.send", { outcome: "refused" });
      return true;
    }
    const secret = (await deps.secrets(claimed.secretRef).catch(() => []))[0];
    let sent: Sent;
    if (!secret) {
      sent = { error: "not_sent", code: "no_secret" };
    } else {
      const body = Buffer.from(JSON.stringify({ actionId: claimed.id, receiptId: claimed.receiptId, inReplyTo: claimed.inReplyTo, text: claimed.text }));
      // The action id is the message id, so a receiver can refuse a duplicate.
      const headers = signWebhook({ secret, messageId: claimed.id, timestamp: Math.floor((deps.now ?? Date.now)() / 1000), body });
      sent = await send({ url: claimed.url, body, headers: { ...headers } }).catch(() => ({ error: "no_answer" as const, code: "send_failed" }));
    }
    const verdict = classify(sent);
    await inTenant((tx) => finish(tx, claimed.id, verdict));
    deps.log("action.send", { outcome: verdict.state, code: verdict.code });
    return true;
  }
  return async function pass(): Promise<number> {
    const { rows } = await deps.maintenance.query(
      `SELECT DISTINCT tenant_id FROM app.action WHERE state = 'approved'
         OR (state = 'executing' AND started_at < now() - interval '10 minutes')
         OR (state = 'awaiting_approval' AND created_at < now() - interval '72 hours')`);
    let done = 0;
    for (const r of rows as { tenant_id: string }[]) {
      try {
        if (await one(r.tenant_id)) done++;
      } catch (error) { // one workspace's failure does not stop the others
        deps.log("action.run_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      }
    }
    return done;
  };
}
