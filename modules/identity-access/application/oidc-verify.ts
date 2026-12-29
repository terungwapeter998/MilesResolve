// Verifies an OpenID Connect ID token using only node:crypto: no dependency, no install script. It is deliberately strict:
// the algorithm comes from our allow-list and never from the token, the key comes from the issuer's key set by `kid`,
// and every claim we rely on is checked. Anything else is refused. It proves a token is genuine; it decides nothing about access.
import { createPublicKey, verify as cryptoVerify, type JsonWebKey } from "node:crypto";
import type { VerifiedAssertion } from "../domain/sign-in.ts";

export type Jwk = JsonWebKey & { kid?: string; use?: string; alg?: string };
export type Alg = "RS256" | "ES256";
export interface OidcVerifyConfig {
  provider: string;               // name stored in identity.external_identity.provider
  issuer: string;                 // exact string the provider puts in `iss`
  clientId: string;               // must be the audience
  algs?: readonly Alg[];          // default: both; algorithms outside this list are refused
  mfaAcrValues?: readonly string[]; // `acr` values that mean a second factor was used (Keycloak reports a level, not `amr`); default: none
}
export type Verified = { ok: true; assertion: VerifiedAssertion } | { ok: false; internalReason: string };

export const CLOCK_SKEW_SECONDS = 30;
export const MAX_FUTURE_IAT_SECONDS = 60;
export const MAX_TOKEN_BYTES = 16_384;
const B64URL = /^[A-Za-z0-9_-]+$/;
const MFA_METHODS = new Set(["mfa", "otp", "hwk"]); // password-only ("pwd") never counts

const refuse = (internalReason: string): Verified => ({ ok: false, internalReason });
const decode = (part: string): Buffer | undefined => (B64URL.test(part) ? Buffer.from(part, "base64url") : undefined);
function json(part: string): Record<string, unknown> | undefined {
  const raw = decode(part);
  if (!raw) return undefined;
  try {
    const v: unknown = JSON.parse(raw.toString("utf8"));
    return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

function pickKey(keys: readonly Jwk[], kid: string, alg: Alg): Jwk | string {
  const hits = keys.filter((k) => k.kid === kid);
  if (hits.length !== 1) return hits.length === 0 ? "unknown key id" : "ambiguous key id";
  const k = hits[0] as Jwk;
  if (k.use !== undefined && k.use !== "sig") return "key is not for signatures";
  if (k.alg !== undefined && k.alg !== alg) return "key algorithm does not match";
  if (alg === "RS256") {
    if (k.kty !== "RSA" || typeof k.n !== "string" || typeof k.e !== "string") return "key type does not match algorithm";
    if ((decode(k.n)?.length ?? 0) * 8 < 2048) return "rsa key shorter than 2048 bits";
  } else if (k.kty !== "EC" || k.crv !== "P-256" || typeof k.x !== "string" || typeof k.y !== "string") {
    return "key type does not match algorithm";
  }
  return k;
}

export function verifyIdToken(input: { token: string; config: OidcVerifyConfig; keys: readonly Jwk[]; expectedNonce: string; now: number }): Verified {
  const { token, config, keys, expectedNonce, now } = input;
  if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_BYTES) return refuse("token missing or too large");
  const parts = token.split(".");
  if (parts.length !== 3) return refuse("not a three-part token");
  const [h, p, s] = parts as [string, string, string];
  const header = json(h);
  const claims = json(p);
  const sig = decode(s);
  if (!header || !claims || !sig || sig.length === 0) return refuse("malformed token");
  if ("crit" in header) return refuse("critical header extensions are not supported");
  const allowed = config.algs ?? ["RS256", "ES256"];
  const alg = header["alg"];
  if (typeof alg !== "string" || !(allowed as readonly string[]).includes(alg)) return refuse("algorithm not allowed");
  const kid = header["kid"];
  if (typeof kid !== "string" || kid === "") return refuse("token has no key id");
  const key = pickKey(keys, kid, alg as Alg);
  if (typeof key === "string") return refuse(key);

  let valid = false;
  try {
    const publicKey = createPublicKey({ key, format: "jwk" });
    valid = alg === "ES256"
      ? sig.length === 64 && cryptoVerify("sha256", Buffer.from(`${h}.${p}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, sig)
      : cryptoVerify("sha256", Buffer.from(`${h}.${p}`), publicKey, sig);
  } catch {
    return refuse("signature could not be checked");
  }
  if (!valid) return refuse("bad signature");

  if (claims["iss"] !== config.issuer) return refuse("wrong issuer");
  const aud = claims["aud"];
  const audiences = typeof aud === "string" ? [aud] : Array.isArray(aud) && aud.every((a) => typeof a === "string") ? (aud as string[]) : [];
  if (!audiences.includes(config.clientId)) return refuse("wrong audience");
  if (audiences.length > 1 && claims["azp"] !== config.clientId) return refuse("multiple audiences without matching azp");
  if (claims["azp"] !== undefined && claims["azp"] !== config.clientId) return refuse("authorized party mismatch");
  const exp = claims["exp"];
  const iat = claims["iat"];
  if (typeof exp !== "number" || typeof iat !== "number" || !Number.isFinite(exp) || !Number.isFinite(iat)) return refuse("missing time claims");
  if (exp + CLOCK_SKEW_SECONDS <= now) return refuse("token expired");
  if (iat > now + MAX_FUTURE_IAT_SECONDS) return refuse("token issued in the future");
  if (typeof expectedNonce !== "string" || expectedNonce === "" || claims["nonce"] !== expectedNonce) return refuse("nonce mismatch");
  const sub = claims["sub"];
  if (typeof sub !== "string" || sub.length < 1 || sub.length > 255) return refuse("bad subject");
  const amr = claims["amr"];
  const acr = claims["acr"];
  const mfa = (Array.isArray(amr) && amr.some((m) => typeof m === "string" && MFA_METHODS.has(m)))
    || (typeof acr === "string" && (config.mfaAcrValues ?? []).includes(acr));
  return { ok: true, assertion: { provider: config.provider, subject: sub, authenticatedAt: iat, mfa } };
}
