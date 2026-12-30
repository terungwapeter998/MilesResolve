// The HTTP surface for sign-in, built on node:http only. Every route is fail-closed and answers with fixed text: no provider, database
// or token detail ever reaches the response. Cookies are HttpOnly, Secure (unless explicitly local) and SameSite. State-changing
// requests must come from the configured origin and carry a JSON content type, which a cross-site form cannot send.
import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { startLogin, finishLogin, type OidcClient, type SavedLogin, type FetchFn } from "../application/oidc-flow.ts";
import type { Jwk } from "../application/oidc-verify.ts";
import { signIn, refreshSession, signOut, recordSignInFailure, type SignInPorts } from "../application/sign-in-service.ts";
import type { ServiceCredentials } from "./pg-directory.ts";
import { selectTenant, type SelectionPorts } from "../application/tenant-selection.ts";
import { createLimiter, createPendingStore, type Limiter } from "./http-guards.ts";

export interface SessionReader {
  /** The principal and assurance of a live session whose current refresh token is the one presented, else undefined. Read only. */
  lookup(sessionId: string, presentedHash: string): Promise<{ principalId: string; assurance: "password" | "mfa" } | undefined>;
}
export interface AuthHttpConfig {
  client: OidcClient;
  allowedOrigin: string;       // exact origin of the web app, e.g. https://app.example.com
  postLoginUrl: string;        // fixed address to return to after sign-in: never taken from the request
  secureCookies: boolean;      // false only for local development over http
  loginAcr?: string;           // e.g. "2" to ask the provider for a second factor
  signIn: SignInPorts;
  sessions: SessionReader;
  tenants: SelectionPorts;
  /** Given only where workloads are meant to sign in: adds POST /auth/service-token, the one place a service credential is accepted. */
  services?: ServiceCredentials;
  fetchFn: FetchFn;
  keys: () => Promise<readonly Jwk[]>;
  refreshKeys?: () => Promise<readonly Jwk[]>;
  now?: () => number;          // seconds
  limiter?: Limiter;
  trustProxy?: boolean;         // true only behind a proxy that appends the caller to X-Forwarded-For
  maxBodyBytes?: number;
}
const LOGIN_COOKIE = "mr_login";
const SESSION_COOKIE = "mr_session";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function createAuthHandler(cfg: AuthHttpConfig): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  const nowSeconds = cfg.now ?? (() => Math.floor(Date.now() / 1000));
  const limiter = cfg.limiter ?? createLimiter({ max: 30, windowMs: 60_000 });
  const maxBody = cfg.maxBodyBytes ?? 2048;
  const pending = createPendingStore<SavedLogin>({ ttlMs: 10 * 60_000, max: 5_000, newId: () => randomBytes(24).toString("base64url") });
  const flags = `HttpOnly; Path=/auth; ${cfg.secureCookies ? "Secure; " : ""}`;
  const setCookie = (res: ServerResponse, name: string, value: string, maxAge: number, sameSite: "Strict" | "Lax") =>
    appendCookie(res, `${name}=${value}; ${flags}SameSite=${sameSite}; Max-Age=${maxAge}`);
  const clear = (res: ServerResponse, name: string) => appendCookie(res, `${name}=; ${flags}SameSite=Strict; Max-Age=0`);

  const send = (res: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}) => {
    res.statusCode = status;
    res.setHeader("cache-control", "no-store");
    res.setHeader("x-content-type-options", "nosniff");
    for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
    if (body === undefined) return void res.end();
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(body));
  };
  const refuse = (res: ServerResponse, status: number, error: string) => send(res, status, { error });
  const sessionParts = (token: string | undefined) => {
    const dot = token ? token.indexOf(".") : -1;
    return token && dot > 0 && UUID.test(token.slice(0, dot)) ? { sessionId: token.slice(0, dot), token } : undefined;
  };

  async function readJson(req: IncomingMessage): Promise<unknown | undefined> {
    const type = (req.headers["content-type"] ?? "").split(";")[0]?.trim().toLowerCase();
    if (type !== "application/json") return undefined;
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > maxBody) return undefined;
      chunks.push(chunk as Buffer);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return undefined; }
  }
  const sameOrigin = (req: IncomingMessage) => req.headers.origin === cfg.allowedOrigin;

  return async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://local");
      const route = `${req.method} ${url.pathname}`;
      const known = ["GET /auth/login", "GET /auth/callback", "POST /auth/refresh", "POST /auth/logout", "POST /auth/tenant",
        ...(cfg.services ? ["POST /auth/service-token"] : [])];
      if (!known.includes(route)) {
        return refuse(res, known.some((k) => k.endsWith(` ${url.pathname}`)) ? 405 : 404, "not found");
      }
      // The last entry is the one our proxy wrote; earlier ones are whatever the caller chose to send.
      const forwarded = cfg.trustProxy ? String(req.headers["x-forwarded-for"] ?? "").split(",").at(-1)!.trim() : "";
      if (!limiter.allow(`${forwarded || (req.socket.remoteAddress ?? "?")} ${url.pathname}`)) return refuse(res, 429, "too many requests");
      const cookies = parseCookies(req.headers.cookie);

      if (route === "GET /auth/login") {
        const { url: target, saved } = startLogin(cfg.client, cfg.loginAcr ? { acrValues: cfg.loginAcr } : {});
        const id = pending.put(saved);
        if (!id) return refuse(res, 503, "try again later");
        setCookie(res, LOGIN_COOKIE, id, 600, "Lax"); // Lax: the provider redirects back with a top-level GET
        return send(res, 302, undefined, { location: target });
      }

      if (route === "GET /auth/callback") {
        const saved = cookies[LOGIN_COOKIE] ? pending.take(cookies[LOGIN_COOKIE]) : undefined;
        clear(res, LOGIN_COOKIE);
        if (!saved) { // no matching login started by this browser
          await recordSignInFailure(cfg.signIn, "no login was started by this browser");
          return refuse(res, 401, "sign-in failed");
        }
        const params = Object.fromEntries(["code", "state", "error"].map((k) => [k, url.searchParams.get(k) ?? undefined]));
        const verified = await finishLogin({ client: cfg.client, params: params as never, saved, fetchFn: cfg.fetchFn, keys: cfg.keys,
          ...(cfg.refreshKeys ? { refreshKeys: cfg.refreshKeys } : {}), now: nowSeconds() });
        if (!verified.ok) {
          await recordSignInFailure(cfg.signIn, "the provider's answer was not accepted");
          return refuse(res, 401, "sign-in failed");
        }
        const opened = await signIn(cfg.signIn, { assertion: verified.assertion, now: nowSeconds() });
        if (!opened.ok) return refuse(res, 401, "sign-in failed");
        setCookie(res, SESSION_COOKIE, opened.refreshToken, 8 * 3600, "Strict");
        return send(res, 302, undefined, { location: cfg.postLoginUrl });
      }

      // A workload, not a browser: it proves itself with its own credential and no cookie is read, so there is no origin to check.
      // The token is never a second-factor one, so nothing that needs step-up is reachable with it.
      if (route === "POST /auth/service-token" && cfg.services) {
        const credential = /^Bearer ([0-9a-f-]{36}\.[A-Za-z0-9_-]{32,128})$/.exec(req.headers.authorization ?? "")?.[1];
        const input = await readJson(req);
        const wanted = input !== null && typeof input === "object" ? (input as Record<string, unknown>)["tenantId"] : undefined;
        if (!credential || typeof wanted !== "string" || !UUID.test(wanted)) return refuse(res, 400, "bad request");
        const principalId = await cfg.services.verify(credential);
        if (!principalId) {
          await cfg.services.refused("credential not accepted").catch(() => {});
          return refuse(res, 401, "not accepted");
        }
        const chosen = await selectTenant(cfg.tenants, { principalId, tenantId: wanted, assurance: "password" });
        if (!chosen.ok) return refuse(res, 403, chosen.publicMessage);
        return send(res, 200, { token: chosen.token });
      }

      // Everything below changes state or reveals session data: same origin only, JSON only.
      if (!sameOrigin(req)) return refuse(res, 403, "forbidden");
      const body = await readJson(req);
      if (body === undefined) return refuse(res, 400, "bad request");
      const cookie = cookies[SESSION_COOKIE];

      if (route === "POST /auth/refresh") {
        const r = await refreshSession(cfg.signIn, cookie ?? "");
        if (!r.ok) { clear(res, SESSION_COOKIE); return refuse(res, 401, "session ended"); }
        setCookie(res, SESSION_COOKIE, r.refreshToken, 8 * 3600, "Strict");
        return send(res, 204);
      }
      if (route === "POST /auth/logout") {
        await signOut(cfg.signIn, cookie ?? "");
        clear(res, SESSION_COOKIE); // cleared whether or not a session was ended
        return send(res, 204);
      }
      // POST /auth/tenant
      const parts = sessionParts(cookie);
      const tenantId = body !== null && typeof body === "object" ? (body as Record<string, unknown>)["tenantId"] : undefined;
      if (!parts || typeof tenantId !== "string" || !UUID.test(tenantId)) return refuse(res, 400, "bad request");
      const secret = parts.token.slice(parts.sessionId.length + 1);
      const live = await cfg.sessions.lookup(parts.sessionId, createHash("sha256").update(secret).digest("hex"));
      if (!live) return refuse(res, 401, "session ended");
      const sel = await selectTenant(cfg.tenants, { principalId: live.principalId, tenantId, assurance: live.assurance });
      if (!sel.ok) return refuse(res, 403, sel.publicMessage);
      return send(res, 200, { token: sel.token });
    } catch {
      if (!res.headersSent) refuse(res, 500, "error"); // never the cause
      else res.end();
    }
  };
}

function appendCookie(res: ServerResponse, value: string) {
  const prev = res.getHeader("set-cookie");
  res.setHeader("set-cookie", prev === undefined ? [value] : [...(Array.isArray(prev) ? prev : [String(prev)]), value]);
}
function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = Object.create(null) as Record<string, string>;
  for (const part of (header ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) { const k = part.slice(0, i).trim(); if (!(k in out)) out[k] = part.slice(i + 1).trim(); } // first one wins
  }
  return out;
}
