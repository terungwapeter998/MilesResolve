// Places arriving messages into conversations. Works from stored rows, so a restart or a second worker changes nothing.
import { associatePending, pendingWorkspaces } from "../../modules/continuity/api/index.ts";
import { withTenant, type Pool } from "../../libs/tenant-context/src/with-tenant.ts";

export function createContinuityRunner(deps: { appPool: Pool; maintenance: Parameters<typeof pendingWorkspaces>[0];
  mintToken: (tenant: string) => string;
  log: (name: string, fields?: Record<string, string | number>) => void }) {
  return async () => {
    let done = 0;
    for (const { tenant } of await pendingWorkspaces(deps.maintenance)) {
      try {
        done += await withTenant(deps.appPool, deps.mintToken(tenant), (tx) => associatePending(tx, {
          failed: (code) => deps.log("continuity.message_failed", { code: code.slice(0, 20) }) }));
      } catch (error) { // one workspace's failure does not stop the others
        deps.log("continuity.run_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      }
    }
    return done;
  };
}
