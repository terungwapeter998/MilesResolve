// One public request: key, rate limit, scope, then the route inside the workspace's own transaction as the client's service
// principal, so the database applies the same permissions as anywhere else. Errors carry a stable code and no internals.
import { createHash, randomUUID } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { withTenant, type Pool } from "../../libs/tenant-context/src/with-tenant.ts";
import { keyHash, looksLikeKey, looksLikeToken } from "../../modules/developer/api/index.ts";
import { oauth } from "./oauth.ts";
import { ApiError, openapi, ROUTES, UUID, type Route } from "./routes.ts";

const MAX_BODY = 16_384;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9_.:-]{8,128}$/;

export interface Deps {
  appPool: Pool;
  ingress: { query(text: string, params?: unknown[]): Promise<unknown> };
  mintToken(tenant: string, principal: string): string;
  /** False when this address has asked too often. */
  allow(address: string): boolean;
  trustProxy?: boolean; // true only behind a proxy that appends the caller to X-Forwarded-For
  log(name: string, fields?: Record<string, string | number>): void;
}
interface Client { tenant_id: string; client_id: string; principal_id: string; scopes: string[] }

const matchers = ROUTES.map((r) => ({ route: r, pattern: new RegExp(`^${r.path.replace("{id}", `(${UUID})`)}$`) }));

const readBody = (req: IncomingMessage) => new Promise<Record<string, unknown>>((done, fail) => {
  const parts: Buffer[] = [];
  let size = 0;
  req.on("data", (part: Buffer) => {
    size += part.length;
    if (size > MAX_BODY) { fail(new ApiError(413, "too_large", "the body is too large")); req.destroy(); } else parts.push(part);
  });
  req.on("error", fail);
  req.on("end", () => {
    try {
      const value = JSON.parse(Buffer.concat(parts).toString("utf8") || "{}");
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("not an object");
      done(value);
    } catch { fail(new ApiError(400, "invalid_request", "send a JSON object")); }
  });
});

function problem(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  const { code, message } = error as { code?: string; message?: string };
  if (code === "28000") return new ApiError(403, "forbidden", "this workspace is not served here at present");
  if (code === "42501") return new ApiError(403, "forbidden", "not permitted");
  if (code === "53400") return new ApiError(409, "quota_exceeded", "the subscription does not allow any more of these");
  if (code === "22023" || code === "22P02") return new ApiError(400, "invalid_request", "a value is not accepted");
  if (code === "55000" || code === "23505" || code === "23514" || code === "23503") {
    return new ApiError(409, "conflict", "not allowed in the current state");
  }
  if (/^no such /.test(message ?? "")) return new ApiError(404, "not_found", "not found");
  return new ApiError(500, "internal_error", "something went wrong; nothing was changed");
}

async function perform(deps: Deps, client: Client, route: Route, ids: string[], req: IncomingMessage, url: URL) {
  const body = route.method === "POST" ? await readBody(req) : {};
  const input = { ids, query: url.searchParams, body };
  const token = deps.mintToken(client.tenant_id, client.principal_id);
  if (!route.write) return { status: 200, value: await withTenant(deps.appPool, token, (tx) => route.run!(tx, input)) };

  const given = req.headers["idempotency-key"];
  if (typeof given !== "string" || !IDEMPOTENCY_KEY.test(given)) {
    throw new ApiError(400, "invalid_request", "send an Idempotency-Key of 8 to 128 characters");
  }
  const key = createHash("sha256").update(`${client.client_id}:${given}`).digest("hex");
  const print = createHash("sha256").update(`${url.pathname}\n${JSON.stringify(body, Object.keys(body).sort())}`).digest("hex");
  // Claim, work and completion commit together: a failure leaves no claim, a success can never be done twice.
  return withTenant(deps.appPool, token, async (tx) => {
    const claim = ((await tx.query("SELECT outcome, result_ref AS ref FROM app.idempotency_claim('api.write', $1, $2)", [key, print])) as
      { rows: { outcome: string; ref: string | null }[] }).rows[0]!;
    if (claim.outcome === "conflict") throw new ApiError(409, "idempotency_conflict", "this key was used for a different request");
    if (claim.outcome === "succeeded") return { status: 200, value: { id: claim.ref }, replayed: true };
    if (claim.outcome !== "claimed") throw new ApiError(409, "conflict", "the earlier request has no known outcome");
    const made = await route.write!(tx, input);
    await tx.query("SELECT app.idempotency_complete('api.write', $1, 'succeeded', $2)", [key, made.id]);
    return { status: 201, value: { id: made.id } };
  });
}

export function createApiHandler(deps: Deps) {
  return async (req: IncomingMessage, res: ServerResponse) => {
    const requestId = randomUUID();
    const send = (status: number, value: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
        "x-content-type-options": "nosniff", "mr-request-id": requestId, ...headers });
      res.end(JSON.stringify(value));
    };
    const fail = (e: ApiError) => send(e.status, { error: { code: e.code, message: e.message, requestId } },
      e.status === 429 ? { "retry-after": "60" } : e.status === 401 ? { "www-authenticate": "Bearer" } : {});

    let client: Client | undefined, route: Route | undefined, status = 500;
    try {
      const url = new URL(req.url ?? "/", "http://api.invalid");
      if (req.method === "GET" && url.pathname === "/v1/openapi.json") return send(200, openapi());
      // behind a proxy every caller has the proxy's address; the entry it appended is the only one it vouches for
      const forwarded = deps.trustProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim() : "";
      if (!deps.allow(forwarded || (req.socket.remoteAddress ?? ""))) throw new ApiError(429, "rate_limited", "too many requests");
      if (await oauth(deps.ingress, req, res, url.pathname)) return;
      const key = req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : "";
      // a workspace's own key, or an installed application's access token: both resolve to an API client
      const lookup = looksLikeKey(key) ? "app.api_authenticate" : looksLikeToken("mra", key) ? "app.oauth_authenticate" : null;
      client = lookup
        ? ((await deps.ingress.query(`SELECT * FROM ${lookup}($1)`, [keyHash(key)])) as { rows: Client[] }).rows[0]
        : undefined;
      if (!client) throw new ApiError(401, "unauthorized", "a valid API key is required");
      const found = matchers.find((m) => m.route.method === req.method && m.pattern.test(url.pathname));
      if (!found) throw new ApiError(404, "not_found", "no such endpoint");
      route = found.route;
      // admitted in its own transaction, so a request that then fails still counts
      const admitted = await withTenant(deps.appPool, deps.mintToken(client.tenant_id, client.principal_id), async (tx) =>
        ((await tx.query("SELECT app.api_admit($1, $2) AS ok", [client!.client_id, requestId])) as { rows: { ok: boolean }[] }).rows[0]!.ok);
      if (!admitted) throw new ApiError(429, "rate_limited", "this client has used its requests for the minute");
      if (!client.scopes.includes(route.scope)) throw new ApiError(403, "forbidden", `this key lacks the scope ${route.scope}`);
      const done = await perform(deps, client, route, found.pattern.exec(url.pathname)!.slice(1), req, url);
      status = done.status;
      send(status, done.value, "replayed" in done && done.replayed ? { "idempotency-replayed": "true" } : {});
    } catch (error) {
      const known = problem(error);
      status = known.status;
      if (status >= 500) deps.log("api.error", { code: String((error as { code?: string }).code ?? "unknown") });
      if (!res.headersSent) fail(known);
    } finally {
      if (client && route && status !== 429) {
        const c = client, r = route;
        await withTenant(deps.appPool, deps.mintToken(c.tenant_id, c.principal_id), (tx) => tx.query(
          "INSERT INTO app.api_request (tenant_id, id, client_id, method, route, status) VALUES (app.current_tenant(), $1, $2, $3, $4, $5)",
          [requestId, c.client_id, r.method, r.path, status])).catch(() => deps.log("api.log_failed"));
      }
    }
  };
}
