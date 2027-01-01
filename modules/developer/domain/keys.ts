// API keys and webhook signatures. An API key is random and only its SHA-256 is stored. A webhook secret is not stored at
// all: it is derived from one master key, the address and a version, so it can be shown once and recomputed to sign.
import { createHash, createHmac, randomBytes } from "node:crypto";

export const KEY_PREFIX = "mrk_";
export const newApiKey = () => KEY_PREFIX + randomBytes(32).toString("base64url");
export const keyHash = (key: string) => createHash("sha256").update(key).digest("hex");
export const looksLikeKey = (v: unknown): v is string => typeof v === "string" && /^mrk_[A-Za-z0-9_-]{43}$/.test(v);

/** OAuth and application secrets: random, prefixed by kind, stored only as their SHA-256 (keyHash). */
export type TokenKind = "mra" | "mrt" | "mrc" | "mrs"; // access, refresh, authorization code, application secret
export const newToken = (kind: TokenKind) => `${kind}_${randomBytes(32).toString("base64url")}`;
export const looksLikeToken = (kind: TokenKind, v: unknown): v is string =>
  typeof v === "string" && new RegExp(`^${kind}_[A-Za-z0-9_-]{43}$`).test(v);
/** RFC 7636 S256. */
export const challengeOf = (verifier: string) => createHash("sha256").update(verifier).digest("base64url");

export function endpointSecret(master: string, tenantId: string, endpointId: string, version: number): string {
  if (master.length < 32) throw new Error("the webhook master key is too short");
  return "whsec_" + createHmac("sha256", master).update(`${tenantId}:${endpointId}:${version}`).digest("base64url");
}

/** `t=<seconds>,v1=<hex>` over "<t>.<body>"; one v1 for each secret while two are accepted. */
export function signatureHeader(secrets: readonly string[], timestamp: number, body: string): string {
  return [`t=${timestamp}`, ...secrets.map((s) => `v1=${createHmac("sha256", s).update(`${timestamp}.${body}`).digest("hex")}`)].join(",");
}

export const MAX_ATTEMPTS = 8;
/** Seconds to the next try: 30 s doubling to 1 h, with up to a fifth of jitter. */
export function backoff(attempts: number, random = Math.random()): number {
  const base = Math.min(3600, 30 * 2 ** Math.max(0, attempts - 1));
  return Math.round(base * (1 + random / 5));
}
