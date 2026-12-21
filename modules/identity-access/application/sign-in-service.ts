// Turns a provider-verified assertion into a session, and rotates sessions. Storage is behind ports (the SQL lives in migration 002).
// The raw refresh token is returned once and never stored: only its SHA-256 digest is.
import { createHash, randomBytes } from "node:crypto";
import { resolveSignIn, type LinkedIdentity, type VerifiedAssertion, GENERIC_REFUSAL } from "../domain/sign-in.ts";

export type RefreshStatus = "ok" | "replay" | "expired" | "revoked" | "unknown";
export interface SignInPorts {
  findLink(provider: string, subject: string): Promise<LinkedIdentity | undefined>;
  openSession(input: { principalId: string; assurance: "password" | "mfa"; refreshHash: string; absoluteSeconds: number; idleSeconds: number }): Promise<string>;
  rotate(sessionId: string, presentedHash: string, newHash: string): Promise<RefreshStatus>;
}
export const SESSION_ABSOLUTE_SECONDS = 8 * 3600;
export const SESSION_IDLE_SECONDS = 30 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const digest = (secret: string) => createHash("sha256").update(secret).digest("hex");
const newSecret = () => randomBytes(32).toString("base64url");

export type Opened = { ok: true; principalId: string; sessionId: string; refreshToken: string; assurance: "password" | "mfa" }
  | { ok: false; internalReason: string; publicMessage: string };

export async function signIn(ports: SignInPorts, input: { assertion: VerifiedAssertion; now: number }): Promise<Opened> {
  const refused = (internalReason: string): Opened => ({ ok: false, internalReason, publicMessage: GENERIC_REFUSAL });
  try {
    const link = await ports.findLink(input.assertion.provider, input.assertion.subject);
    const result = resolveSignIn({ assertion: input.assertion, link, now: input.now });
    if (result.kind !== "AUTHENTICATED") return refused(result.internalReason);
    const secret = newSecret();
    const sessionId = await ports.openSession({ principalId: result.principalId, assurance: result.assurance, refreshHash: digest(secret),
      absoluteSeconds: SESSION_ABSOLUTE_SECONDS, idleSeconds: SESSION_IDLE_SECONDS });
    return { ok: true, principalId: result.principalId, sessionId, refreshToken: `${sessionId}.${secret}`, assurance: result.assurance };
  } catch {
    return refused("dependency failed");
  }
}

export type Refreshed = { ok: true; refreshToken: string } | { ok: false; reason: RefreshStatus | "malformed" | "dependency" };

export async function refreshSession(ports: SignInPorts, presentedToken: string): Promise<Refreshed> {
  const dot = typeof presentedToken === "string" ? presentedToken.indexOf(".") : -1;
  const sessionId = dot > 0 ? presentedToken.slice(0, dot) : "";
  const secret = dot > 0 ? presentedToken.slice(dot + 1) : "";
  if (!UUID.test(sessionId) || secret.length < 32 || secret.length > 128) return { ok: false, reason: "malformed" };
  const next = newSecret();
  try {
    const status = await ports.rotate(sessionId, digest(secret), digest(next));
    return status === "ok" ? { ok: true, refreshToken: `${sessionId}.${next}` } : { ok: false, reason: status };
  } catch {
    return { ok: false, reason: "dependency" };
  }
}
