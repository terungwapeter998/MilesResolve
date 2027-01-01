interface Db { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

/** Asked before anything leaves the platform or is deleted. Closed on doubt: if the hold cannot be read, work waits. */
export function createRecoveryGate(db: Db, options: { ttlMs?: number; now?: () => number; onError?: () => void } = {}) {
  const ttl = options.ttlMs ?? 5000, now = options.now ?? Date.now;
  let held = true, until = 0;
  return async (): Promise<boolean> => {
    if (now() < until) return held;
    try {
      held = rows<{ held: boolean }>(await db.query(
        "SELECT EXISTS (SELECT 1 FROM platform.recovery_hold WHERE released_at IS NULL) AS held"))[0]!.held;
      until = now() + ttl;
    } catch {
      held = true;
      until = 0;
      options.onError?.();
    }
    return held;
  };
}

/** Figures for the dashboards and alerts, from the database's own counters and the operations records. */
export async function reliabilityStats(maintenance: Db) {
  return rows<{ metric: string; label: string; n: number }>(await maintenance.query(
    `SELECT 'db_connections' AS metric, '' AS label, numbackends::float8 AS n FROM pg_catalog.pg_stat_database WHERE datname = current_database()
     UNION ALL SELECT 'db_connection_limit', '', current_setting('max_connections')::float8
     UNION ALL SELECT 'db_deadlocks_total', '', deadlocks::float8 FROM pg_catalog.pg_stat_database WHERE datname = current_database()
     UNION ALL SELECT 'db_rollbacks_total', '', xact_rollback::float8 FROM pg_catalog.pg_stat_database WHERE datname = current_database()
     UNION ALL SELECT 'db_size_bytes', '', pg_database_size(current_database())::float8
     UNION ALL SELECT 'recovery_hold', '', count(*)::float8 FROM platform.recovery_hold WHERE released_at IS NULL
     UNION ALL SELECT 'incidents_open', severity, count(*)::float8 FROM platform.ops_incident WHERE state <> 'closed' GROUP BY severity
     UNION ALL SELECT 'exercise_age_seconds', kind, extract(epoch FROM now() - max(finished_at))::float8
       FROM platform.recovery_exercise WHERE result = 'passed' GROUP BY kind`));
}
