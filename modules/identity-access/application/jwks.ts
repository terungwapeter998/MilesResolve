// Fetches and caches the issuer's public signing keys. Public keys are not secret, so the risks here are availability and abuse:
// the endpoint must be https (http only for localhost), redirects are refused, size and key count are capped, concurrent fetches
// share one request, and refreshes are rate-limited so a stream of tokens with random key ids cannot turn into a stream of requests.
// If the issuer is unreachable, keys at most `maxStaleSeconds` old are still used; with nothing usable cached the call throws (fail closed).
import type { Jwk } from "./oidc-verify.ts";

export type JwksFetch = (url: string, init: { method: "GET"; headers: Record<string, string>; signal: AbortSignal; redirect: "error" }) =>
  Promise<{ ok: boolean; status: number; text(): Promise<string> }>;
export interface JwksOptions {
  url: string;
  fetchFn: JwksFetch;
  nowMs?: () => number;
  ttlSeconds?: number;          // serve from cache this long
  minRefreshSeconds?: number;   // never fetch more often than this, whatever the caller asks
  maxStaleSeconds?: number;     // keep using cached keys this long if the issuer cannot be reached
}
export const JWKS_TIMEOUT_MS = 5_000;
export const JWKS_MAX_BYTES = 65_536;
export const JWKS_MAX_KEYS = 20;

export interface JwksSource { keys(): Promise<readonly Jwk[]>; refresh(): Promise<readonly Jwk[]> }

export function createJwksSource(o: JwksOptions): JwksSource {
  const u = (() => { try { return new URL(o.url); } catch { return undefined; } })();
  if (!u || !(u.protocol === "https:" || (u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1")))) {
    throw new Error("jwks url must be https (http only for localhost)");
  }
  const nowMs = o.nowMs ?? Date.now;
  const ttl = (o.ttlSeconds ?? 300) * 1000;
  const minGap = (o.minRefreshSeconds ?? 30) * 1000;
  const maxStale = (o.maxStaleSeconds ?? 3600) * 1000;
  let cache: { keys: readonly Jwk[]; at: number } | undefined;
  let lastAttempt = Number.NEGATIVE_INFINITY;
  let inflight: Promise<readonly Jwk[]> | undefined;

  async function load(): Promise<readonly Jwk[]> {
    lastAttempt = nowMs();
    try {
      const res = await o.fetchFn(o.url, { method: "GET", headers: { accept: "application/json" }, signal: AbortSignal.timeout(JWKS_TIMEOUT_MS), redirect: "error" });
      if (!res.ok) throw new Error("status");
      const text = await res.text();
      if (text.length > JWKS_MAX_BYTES) throw new Error("size");
      const body: unknown = JSON.parse(text);
      const list = body !== null && typeof body === "object" ? (body as Record<string, unknown>)["keys"] : undefined;
      if (!Array.isArray(list)) throw new Error("shape");
      const keys = list.filter((k): k is Jwk => k !== null && typeof k === "object" && typeof (k as Jwk).kty === "string").slice(0, JWKS_MAX_KEYS);
      if (keys.length === 0) throw new Error("empty");
      cache = { keys, at: nowMs() };
      return keys;
    } catch {
      if (cache && nowMs() - cache.at <= maxStale) return cache.keys; // bounded staleness
      throw new Error("signing keys unavailable");
    }
  }
  const shared = () => (inflight ??= load().finally(() => { inflight = undefined; }));

  return {
    async keys() {
      if (cache && nowMs() - cache.at < ttl) return cache.keys;
      if (cache && nowMs() - lastAttempt < minGap) return cache.keys;
      return shared();
    },
    async refresh() {
      if (cache && nowMs() - lastAttempt < minGap) return cache.keys;
      return shared();
    },
  };
}
