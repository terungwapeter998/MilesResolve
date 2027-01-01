// Connector runtime: validation, synchronisation and webhook hints, one workspace at a time.
import { integrationWorkspaces, runIntegration, type Tx } from "../../modules/integration/api/index.ts";
import { withTenant, type Pool } from "../../libs/tenant-context/src/with-tenant.ts";

export function createIntegrationRunner(deps: { appPool: Pool; maintenance: Tx; mintToken: (tenant: string) => string;
  secrets: (ref: string) => Promise<string[]>; log: (name: string, fields: Record<string, string | number>) => void }) {
  return async () => {
    let done = 0;
    for (const { tenant } of await integrationWorkspaces(deps.maintenance)) {
      try {
        done += await runIntegration({ secrets: deps.secrets, log: deps.log,
          inTenant: (work) => withTenant(deps.appPool, deps.mintToken(tenant), work) });
      } catch (error) { // one workspace's failure does not stop the others
        deps.log("integration.run_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      }
    }
    return done;
  };
}
