// Keeps the analytical facts current. Each workspace and source has its own transaction, so one failure stops only itself.
import { dueProjections, projectSource, projectionFailed, reportWorkspaces, runDueReports, experimentWorkspaces, assignArms,
  KEPT_DAYS, ROUTINE_DAYS } from "../../modules/analytics/api/index.ts";
import { withTenant, type Pool } from "../../libs/tenant-context/src/with-tenant.ts";

export function createAnalyticsRunner(deps: { appPool: Pool; maintenance: Parameters<typeof dueProjections>[0];
  mintToken: (tenant: string) => string;
  log: (name: string, fields?: Record<string, string | number>) => void }) {
  return async () => {
    let done = 0;
    // experiment arms and due reports, each workspace on its own
    for (const [name, workspaces, work] of [["arms", experimentWorkspaces, assignArms], ["reports", reportWorkspaces, runDueReports]] as const) {
      for (const { tenant } of await workspaces(deps.maintenance)) {
        try {
          done += await withTenant(deps.appPool, deps.mintToken(tenant), work);
        } catch (error) {
          deps.log("analytics.task_failed", { task: name, code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
        }
      }
    }
    for (const { tenant, kind, first } of await dueProjections(deps.maintenance)) {
      try {
        await withTenant(deps.appPool, deps.mintToken(tenant), (tx) => projectSource(tx, kind, first ? KEPT_DAYS : ROUTINE_DAYS));
        done++;
      } catch (error) {
        const code = String((error as { code?: unknown }).code ?? "error");
        deps.log("analytics.projection_failed", { source: kind, code: code.slice(0, 20) });
        await withTenant(deps.appPool, deps.mintToken(tenant), (tx) => projectionFailed(tx, kind, code)).catch(() => {});
      }
    }
    return done;
  };
}
