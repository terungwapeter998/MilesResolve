// Turns a provider-verified assertion into a session, and rotates sessions. Storage is behind ports (the SQL lives in migration 002).
// The raw refresh token is returned once and never stored: only its SHA-256 digest is.
import { createHash, randomBytes } from "node:crypto";
import { resolveSignIn, type LinkedIdentity, type VerifiedAssertion, GENERIC_REFUSAL } from "../domain/sign-in.ts";

export type RefreshStatus = "ok" | "replay" | "expired" | "revoked" | "unknown";
export interface SignInPorts {
  findLink(provider: string, subject: string): Promise<LinkedIdentity | undefined>;
  openSession(input: { principalId: string; assurance: "password" | "mfa"; refreshHash: string; absoluteSeconds: number; idleSeconds: number }): Promise<string>;
  rotate(sessionId: string, presentedHash: string, newHash: string): Promise<RefreshStatus>;
  /** Ends the session only if the presented digest is its current refresh token. True when a session was ended. */
  revoke(sessionId: string, presentedHash: string): Promise<boolean>;
  /** Records a refused sign-in. `reason` is fixed text from this module, never anything a provider or caller sent. */
  recordFailure?(reason: string): Promise<void>;
}
/** A failure to record never changes the refusal. */
export async function recordSignInFailure(ports: SignInPorts, reason: string): Promise<void> {
  try { await ports.recordFailure?.(reason); } catch { /* the refusal stands */ }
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
    if (result.kind !== "AUTHENTICATED") {
      await recordSignInFailure(ports, result.internalReason);
      return refused(result.internalReason);
    }
    const secret = newSecret();
    const sessionId = await ports.openSession({ principalId: result.principalId, assurance: result.assurance, refreshHash: digest(secret),
      absoluteSeconds: SESSION_ABSOLUTE_SECONDS, idleSeconds: SESSION_IDLE_SECONDS });
    return { ok: true, principalId: result.principalId, sessionId, refreshToken: `${sessionId}.${secret}`, assurance: result.assurance };
  } catch {
    return refused("dependency failed");
  }
}

function split(token: string): { sessionId: string; secret: string } | undefined {
  const dot = typeof token === "string" ? token.indexOf(".") : -1;
  const sessionId = dot > 0 ? token.slice(0, dot) : "";
  const secret = dot > 0 ? token.slice(dot + 1) : "";
  return UUID.test(sessionId) && secret.length >= 32 && secret.length <= 128 ? { sessionId, secret } : undefined;
}

export type Refreshed = { ok: true; refreshToken: string } | { ok: false; reason: RefreshStatus | "malformed" | "dependency" };

export async function refreshSession(ports: SignInPorts, presentedToken: string): Promise<Refreshed> {
  const parts = split(presentedToken);
  if (!parts) return { ok: false, reason: "malformed" };
  const { sessionId, secret } = parts;
  const next = newSecret();
  try {
    const status = await ports.rotate(sessionId, digest(secret), digest(next));
    return status === "ok" ? { ok: true, refreshToken: `${sessionId}.${next}` } : { ok: false, reason: status };
  } catch {
    return { ok: false, reason: "dependency" };
  }
}

// Logout needs the session's current refresh token, so possessing a session id alone cannot end someone else's session.
// A stale (already rotated) or unknown token ends nothing; the caller should still clear its own cookie either way.
export async function signOut(ports: SignInPorts, presentedToken: string): Promise<{ ok: boolean }> {
  const parts = split(presentedToken);
  if (!parts) return { ok: false };
  try {
    return { ok: await ports.revoke(parts.sessionId, digest(parts.secret)) };
  } catch {
    return { ok: false };
  }
}
