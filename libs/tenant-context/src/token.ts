// ADR-030 (docs/security/phase-3/44). The database is the verification authority; verifyTenantToken
// exists to test parity and for diagnostics. Format: base64url(payload JSON) "." base64url(HMAC-SHA256).
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";

export const MAX_TTL_SECONDS = 60;
export const MAX_FUTURE_SKEW_SECONDS = 5;
export const AUDIENCE = "mr-db";
const MIN_KEY_BYTES = 32;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface MintInput {
  tenantId: string;
  kid: string;
  key: Uint8Array;
  now: number; // seconds since epoch; explicit so callers and tests control the clock
  ttlSeconds?: number;
  principalId?: string; // optional `sub`: the authenticated principal; membership and permissions are decided by the database
  mfa?: boolean;        // optional `mfa`: the session this token was minted from used a second factor (needs a principal)
}

export type VerifyResult =
  | { ok: true; tenantId: string; principalId?: string; mfa?: true }
  | { ok: false; reason: "malformed" | "bad-signature" | "unknown-kid" | "expired" | "not-yet-valid" | "bad-audience" };

const sign = (key: Uint8Array, payload: string) =>
  createHmac("sha256", key).update(payload).digest("base64url");

export function mintTenantToken({ tenantId, kid, key, now, ttlSeconds = MAX_TTL_SECONDS, principalId, mfa }: MintInput): string {
  if (!UUID.test(tenantId)) throw new Error("tenantId must be a lowercase UUID");
  if (key.length < MIN_KEY_BYTES) throw new Error(`key must be at least ${MIN_KEY_BYTES} bytes`);
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > MAX_TTL_SECONDS) {
    throw new Error(`ttl must be between 1 and ${MAX_TTL_SECONDS} seconds`);
  }
  if (principalId !== undefined && !UUID.test(principalId)) throw new Error("principalId must be a lowercase UUID");
  if (mfa !== undefined && typeof mfa !== "boolean") throw new Error("mfa must be a boolean");
  if (mfa === true && principalId === undefined) throw new Error("mfa needs a principal");
  const payload = Buffer.from(
    JSON.stringify({
      tid: tenantId, ...(principalId === undefined ? {} : { sub: principalId }), ...(mfa === true ? { mfa: true } : {}),
      kid, iat: now, exp: now + ttlSeconds, jti: randomUUID(), aud: AUDIENCE,
    }),
  ).toString("base64url");
  return `${payload}.${sign(key, payload)}`;
}

export function verifyTenantToken(
  token: string,
  { keys, now }: { keys: Record<string, Uint8Array>; now: number },
): VerifyResult {
  const parts = typeof token === "string" ? token.split(".") : [];
  if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: "malformed" };
  let claims: Record<string, unknown>;
  try {
    claims = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "malformed" };
  }
  if (typeof claims !== "object" || claims === null || typeof claims.kid !== "string") {
    return { ok: false, reason: "malformed" };
  }
  const key = Object.hasOwn(keys, claims.kid) ? keys[claims.kid] : undefined;
  if (!key) return { ok: false, reason: "unknown-kid" };
  const expected = Buffer.from(sign(key, parts[0]));
  const given = Buffer.from(parts[1]);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return { ok: false, reason: "bad-signature" };
  }
  const { tid, sub, mfa, iat, exp, aud } = claims;
  if (typeof tid !== "string" || !UUID.test(tid) || !Number.isInteger(iat) || !Number.isInteger(exp)) {
    return { ok: false, reason: "malformed" };
  }
  if (sub !== undefined && (typeof sub !== "string" || !UUID.test(sub))) return { ok: false, reason: "malformed" };
  if (mfa !== undefined && (mfa !== true || sub === undefined)) return { ok: false, reason: "malformed" };
  if (aud !== AUDIENCE) return { ok: false, reason: "bad-audience" };
  if ((iat as number) > now + MAX_FUTURE_SKEW_SECONDS) return { ok: false, reason: "not-yet-valid" };
  if ((exp as number) <= now) return { ok: false, reason: "expired" };
  if (sub === undefined) return { ok: true, tenantId: tid };
  return mfa === true ? { ok: true, tenantId: tid, principalId: sub, mfa: true } : { ok: true, tenantId: tid, principalId: sub };
}
