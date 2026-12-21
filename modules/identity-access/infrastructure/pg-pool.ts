// The one place that builds a database connection pool for the identity role. Credentials come from the caller (the environment
// of the running service), never from source. Timeouts bound how long a stuck database can hold a sign-in.
import pg from "pg";
import type { Queryable } from "./pg-session-ports.ts";

export interface IdentityPoolConfig {
  host: string; port: number; database: string; user: string; password?: string;
  ssl?: boolean | { rejectUnauthorized: boolean };
  max?: number;
}
export type IdentityPool = Queryable & { end(): Promise<void> };

export function createIdentityPool(c: IdentityPoolConfig): IdentityPool {
  const pool = new pg.Pool({
    host: c.host, port: c.port, database: c.database, user: c.user,
    ...(c.password === undefined ? {} : { password: c.password }),
    ...(c.ssl === undefined ? {} : { ssl: c.ssl }),
    max: c.max ?? 10,
    connectionTimeoutMillis: 3_000,
    idleTimeoutMillis: 30_000,
    statement_timeout: 5_000,
    query_timeout: 6_000,
    application_name: "mr-identity",
  });
  pool.on("error", () => { /* an idle client failed: the pool discards it; nothing to log that could hold credentials */ });
  return pool as unknown as IdentityPool;
}
