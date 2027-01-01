// What both processes need: configuration from the environment, pools, token signing, structured logs and an internal endpoint.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import pg from "pg";
import { mintTenantToken } from "../../libs/tenant-context/src/token.ts";
import { createMetrics } from "./metrics.ts";
import { currentTrace, redact, severityOf } from "./telemetry.ts";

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

export interface ConfigSpec {
  required?: readonly string[];
  /** Must name a readable, non-empty file. */
  files?: readonly string[];
  urls?: readonly string[];
  /** Positive numbers, when set. */
  numbers?: readonly string[];
  /** The tenant-token key: MR_TOKEN_KEY_FILE and MR_TOKEN_KID. */
  tokenKey?: boolean;
}
/** Checked once at start-up, so that a process with a broken configuration stops at once and says everything that is wrong.
 * Only names are reported, never values. */
export function checkConfig(spec: ConfigSpec): void {
  const problems: string[] = [];
  const value = (name: string) => process.env[name] ?? "";
  const read = (name: string): string | undefined => {
    if (!value(name)) { problems.push(`${name} is required`); return undefined; }
    try {
      const text = readFileSync(value(name), "utf8").trim();
      if (text) return text;
      problems.push(`${name} names an empty file`);
    } catch {
      problems.push(`${name} names a file that cannot be read`);
    }
    return undefined;
  };
  for (const name of spec.required ?? []) if (!value(name)) problems.push(`${name} is required`);
  for (const name of spec.files ?? []) read(name);
  for (const name of spec.urls ?? []) {
    if (!URL.canParse(value(name)) || !/^https?:$/.test(new URL(value(name)).protocol)) problems.push(`${name} must be an http or https URL`);
  }
  for (const name of spec.numbers ?? []) {
    if (value(name) && !(Number(value(name)) > 0 && Number.isFinite(Number(value(name))))) problems.push(`${name} must be a positive number`);
  }
  if (spec.tokenKey) {
    const key = read("MR_TOKEN_KEY_FILE");
    if (key !== undefined && !/^[0-9a-f]{64,}$/.test(key)) problems.push("MR_TOKEN_KEY_FILE must hold at least 64 lowercase hex characters");
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(value("MR_TOKEN_KID"))) problems.push("MR_TOKEN_KID must be 1 to 64 letters, digits, - or _");
  }
  if (problems.length) throw new Error(`configuration is not usable: ${[...new Set(problems)].join("; ")}`);
}

export function pool(user: string): pg.Pool {
  const passwordFile = process.env[`MR_PASSWORD_FILE_${user.toUpperCase()}`];
  const p = new pg.Pool({
    host: env("PGHOST"), port: num("PGPORT", 5432), database: env("PGDATABASE"), user,
    ...(passwordFile ? { password: readFileSync(passwordFile, "utf8").trim() } : {}),
    // TLS always checks the certificate and the host name; PGSSLROOTCERT names the authority when it is a private one
    ...(["require", "verify-ca", "verify-full"].includes(process.env.PGSSLMODE ?? "")
      ? { ssl: { rejectUnauthorized: true, ...(process.env.PGSSLROOTCERT ? { ca: readFileSync(process.env.PGSSLROOTCERT, "utf8") } : {}) } } : {}),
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
    const trace = currentTrace();
    process.stdout.write(JSON.stringify({ at: new Date().toISOString(), severity: severityOf(name), service,
      environment: process.env.MR_ENVIRONMENT || "unset", version: process.env.MR_VERSION || "unset",
      ...(trace ? { trace_id: trace.traceId, span_id: trace.spanId } : {}), name, ...redact(fields) }) + "\n");
  };
  return { metrics, log };
}

// Health and metrics on their own port, bound to the loopback address unless configured otherwise: never on the public one.
// Liveness is about this process only (is any loop stuck), never about a provider; readiness is about what it needs to work.
export function adminServer(render: () => string, ready: () => Promise<unknown>, stalled: () => string[] = () => []) {
  const server = createServer(async (req, res) => {
    const reply = (status: number, body: string) => res.writeHead(status, { "content-type": "text/plain; version=0.0.4" }).end(body);
    if (req.url === "/healthz") {
      const stuck = stalled();
      return stuck.length ? reply(503, `stalled: ${stuck.join(",")}\n`) : reply(200, "ok\n");
    }
    if (req.url === "/metrics") return reply(200, render());
    if (req.url === "/readyz") {
      try { await ready(); return reply(200, "ready\n"); } catch { return reply(503, "not ready\n"); }
    }
    reply(404, "not found\n");
  });
  server.listen(Number(env("MR_ADMIN_PORT", "0")), env("MR_ADMIN_HOST", "127.0.0.1"));
  return server;
}
