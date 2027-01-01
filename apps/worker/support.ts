// Support intake and service levels. Both work from stored rows, so a restart, a delay or a second worker changes nothing.
import { runIntake, supportWorkspaces, sweepCases } from "../../modules/support/api/index.ts";
import { withTenant, type Pool } from "../../libs/tenant-context/src/with-tenant.ts";

export function createSupportRunner(deps: { appPool: Pool; maintenance: Parameters<typeof supportWorkspaces>[0];
  mintToken: (tenant: string) => string;
  log: (name: string, fields?: Record<string, string | number>) => void }) {
  return async () => {
    let done = 0;
    for (const { tenant } of await supportWorkspaces(deps.maintenance)) {
      try {
        // separate transactions: a failing sweep must not hold back new messages, nor the other way round
        done += await withTenant(deps.appPool, deps.mintToken(tenant), runIntake);
        await withTenant(deps.appPool, deps.mintToken(tenant), sweepCases);
      } catch (error) { // one workspace's failure does not stop the others
        deps.log("support.run_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      }
    }
    return done;
  };
}
