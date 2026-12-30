// What both processes need: configuration from the environment, pools, token signing, structured logs and an internal endpoint.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import pg from "pg";
import { mintTenantToken } from "../../libs/tenant-context/src/token.ts";
import { createMetrics } from "./metrics.ts";

export function env(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined || value === "") throw new Error(`${name} is required`);
  return value;
}
export const num = (name: string, fallback: number) => {
  const n = Number(env(name, String(fallback)));
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number`);
  return n;
};

export function pool(user: string): pg.Pool {
  const passwordFile = process.env[`MR_PASSWORD_FILE_${user.toUpperCase()}`];
  const p = new pg.Pool({
    host: env("PGHOST"), port: num("PGPORT", 5432), database: env("PGDATABASE"), user,
    ...(passwordFile ? { password: readFileSync(passwordFile, "utf8").trim() } : {}),
    ...(process.env.PGSSLMODE === "require" ? { ssl: { rejectUnauthorized: true } } : {}),
    max: num("MR_POOL_SIZE", 10), connectionTimeoutMillis: 3_000, statement_timeout: 10_000, query_timeout: 12_000,
  });
  p.on("error", () => {}); // a broken idle client is discarded by the pool
  return p;
}

export function tokenMinter(): (tenantId: string, principalId?: string) => string {
  const key = Buffer.from(readFileSync(env("MR_TOKEN_KEY_FILE"), "utf8").trim(), "hex");
  const kid = env("MR_TOKEN_KID");
  // With a principal, the database applies that person's permissions. The worker uses it only for who asked for the work.
  return (tenantId, principalId) => mintTenantToken({ tenantId, ...(principalId ? { principalId } : {}), kid, key, now: Math.floor(Date.now() / 1000) });
}

export function observability(service: string) {
  const metrics = createMetrics();
  const log = (name: string, fields: Record<string, string | number> = {}) => {
    metrics.log(name, fields);
    process.stdout.write(JSON.stringify({ at: new Date().toISOString(), service, name, ...fields }) + "\n");
  };
  return { metrics, log };
}

// Health and metrics on their own port, bound to the loopback address unless configured otherwise: never on the public one.
export function adminServer(render: () => string, ready: () => Promise<unknown>) {
  const server = createServer(async (req, res) => {
    const reply = (status: number, body: string) => res.writeHead(status, { "content-type": "text/plain; version=0.0.4" }).end(body);
    if (req.url === "/healthz") return reply(200, "ok\n");
    if (req.url === "/metrics") return reply(200, render());
    if (req.url === "/readyz") {
      try { await ready(); return reply(200, "ready\n"); } catch { return reply(503, "not ready\n"); }
    }
    reply(404, "not found\n");
  });
  server.listen(Number(env("MR_ADMIN_PORT", "0")), env("MR_ADMIN_HOST", "127.0.0.1"));
  return server;
}
