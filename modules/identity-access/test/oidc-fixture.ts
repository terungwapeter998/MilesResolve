// Test-only token factory: real RSA and EC keys, real signatures.
import { generateKeyPairSync, sign, createHmac, type KeyObject } from "node:crypto";
import type { Jwk } from "../api/index.ts";

export const ISSUER = "https://id.example.test/realms/mr";
export const CLIENT = "milesresolve-web";
export const NOW = 1_800_000_000;
const b64 = (v: unknown) => Buffer.from(typeof v === "string" ? v : JSON.stringify(v)).toString("base64url");

export interface Pair { privateKey: KeyObject; jwk: Jwk }
export function rsa(kid: string, bits = 2048): Pair {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: bits });
  return { privateKey, jwk: { ...publicKey.export({ format: "jwk" }), kid, use: "sig", alg: "RS256" } };
}
export function ec(kid: string): Pair {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return { privateKey, jwk: { ...publicKey.export({ format: "jwk" }), kid, use: "sig", alg: "ES256" } };
}
export const goodClaims = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  iss: ISSUER, aud: CLIENT, azp: CLIENT, sub: "kc-sub-1", iat: NOW - 5, exp: NOW + 300, nonce: "n1", amr: ["pwd"], ...over,
});
export function token(pair: Pair, alg: "RS256" | "ES256", claims: Record<string, unknown> = goodClaims(), header: Record<string, unknown> = {}): string {
  const h = b64({ alg, kid: pair.jwk.kid, typ: "JWT", ...header });
  const p = b64(claims);
  const data = Buffer.from(`${h}.${p}`);
  const sig = alg === "ES256" ? sign("sha256", data, { key: pair.privateKey, dsaEncoding: "ieee-p1363" }) : sign("sha256", data, pair.privateKey);
  return `${h}.${p}.${sig.toString("base64url")}`;
}
export const unsigned = (claims: Record<string, unknown> = goodClaims()) => `${b64({ alg: "none", kid: "r1" })}.${b64(claims)}.`;
export function hs256WithPublicKeyAsSecret(pair: Pair, claims: Record<string, unknown> = goodClaims()): string {
  const h = b64({ alg: "HS256", kid: pair.jwk.kid });
  const p = b64(claims);
  return `${h}.${p}.${createHmac("sha256", JSON.stringify(pair.jwk)).update(`${h}.${p}`).digest("base64url")}`;
}
