// Establishes what became of sent actions: applies callbacks, asks the receiving system, and gives up to "unknown". It only
// reads from the receiver; nothing here sends an action again.
import { adapters, applyCallbacks, applyReport, claimCheck, deliver, expireVerification,
  type Delivery, type Sent } from "../../modules/execution/api/index.ts";
import { signWebhook } from "../../modules/interaction/api/index.ts";
import { withTenant } from "../../libs/tenant-context/src/with-tenant.ts";
import type { OperationDeps } from "./operations.ts";

type Work<T> = Parameters<typeof withTenant<T>>[2];
const code = (error: unknown) => String((error as { code?: unknown }).code ?? "error").slice(0, 20);

export function createVerificationRunner(deps: OperationDeps & {
  /** Absent: no lookups are made, only callbacks applied and windows closed. */
  secrets?: ((ref: string) => Promise<string[]>) | undefined; send?: (d: Delivery) => Promise<Sent>; now?: () => number }) {
  const send = deps.send ?? deliver;
  async function one(tenant: string): Promise<number> {
    const inTenant = <T>(work: Work<T>) => withTenant(deps.appPool, deps.mintToken(tenant), work);
    let done = await inTenant(applyCallbacks);
    await inTenant(expireVerification);
    if (!deps.secrets) return done;
    const due = await inTenant(claimCheck); // committed before the call, so no transaction is held across it
    if (!due) return done;
    done++;
    const secret = (await deps.secrets(due.secretRef).catch(() => []))[0];
    const adapter = adapters[due.adapter];
    if (!secret || !adapter) {
      deps.log("operation.check", { outcome: !secret ? "no_secret" : "no_adapter" });
      return done;
    }
    const status = await adapter.lookup({ sign: signWebhook, send, now: deps.now }, due, secret)
      .catch(() => ({ result: "unreadable" as const, reference: null }));
    const moved = await inTenant((tx) => applyReport(tx, due.id, "lookup", status.result, status.reference));
    deps.log("operation.check", { outcome: status.result, moved: moved ?? "no" });
    return done;
  }
  return async () => {
    const { rows } = await deps.maintenance.query(
      `SELECT DISTINCT tenant_id FROM app.operation_callback WHERE applied_at IS NULL
       UNION SELECT DISTINCT tenant_id FROM app.operation WHERE (state IN ('accepted', 'unknown') AND verify_after <= now())
         OR (state = 'accepted' AND verify_deadline <= now())`);
    let done = 0;
    for (const r of rows as { tenant_id: string }[]) {
      try {
        done += await one(r.tenant_id);
      } catch (error) { // one workspace's failure does not stop the others
        deps.log("operation.check_failed", { code: code(error) });
      }
    }
    return done;
  };
}
