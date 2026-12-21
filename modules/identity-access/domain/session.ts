import { timingSafeEqual } from "node:crypto";

// Session and refresh-token rules. Only hashes of refresh tokens are stored. Each refresh rotates the token; presenting a
// token that was already rotated is a replay, and ends the whole session (the thief and the owner are indistinguishable).
export interface Session {
  id: string;
  principalId: string;
  assurance: "password" | "mfa";
  issuedAt: number;
  lastSeenAt: number;
  absoluteExpiresAt: number;
  idleSeconds: number;
  currentHash: string;
  previousHashes: readonly string[];
  revoked: boolean;
}
export const MAX_ABSOLUTE_SECONDS = 12 * 3600;
export const MAX_IDLE_SECONDS = 30 * 60;
const HASH = /^[0-9a-f]{64}$/;

export function open(input: { id: string; principalId: string; assurance: "password" | "mfa"; now: number; absoluteSeconds: number; idleSeconds: number; refreshHash: string }): Session {
  const { id, principalId, assurance, now, absoluteSeconds, idleSeconds, refreshHash } = input;
  if (!id || !principalId) throw new Error("session needs an id and a principal");
  if (!HASH.test(refreshHash)) throw new Error("refresh hash must be a sha-256 hex digest");
  if (!Number.isInteger(absoluteSeconds) || absoluteSeconds < 1 || absoluteSeconds > MAX_ABSOLUTE_SECONDS) throw new Error("invalid absolute lifetime");
  if (!Number.isInteger(idleSeconds) || idleSeconds < 1 || idleSeconds > MAX_IDLE_SECONDS) throw new Error("invalid idle timeout");
  return { id, principalId, assurance, issuedAt: now, lastSeenAt: now, absoluteExpiresAt: now + absoluteSeconds, idleSeconds, currentHash: refreshHash, previousHashes: [], revoked: false };
}

export type SessionState = "active" | "revoked" | "expired";
export function stateOf(s: Session, now: number): SessionState {
  if (s.revoked) return "revoked";
  if (now >= s.absoluteExpiresAt || now - s.lastSeenAt >= s.idleSeconds) return "expired";
  return "active";
}

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

export type RefreshResult =
  | { ok: true; session: Session }
  | { ok: false; reason: "revoked" | "expired" | "replay" | "unknown"; session: Session };

export function refresh(s: Session, input: { presentedHash: string; newHash: string; now: number }): RefreshResult {
  const { presentedHash, newHash, now } = input;
  if (!HASH.test(newHash)) throw new Error("new hash must be a sha-256 hex digest");
  const state = stateOf(s, now);
  if (state !== "active") return { ok: false, reason: state, session: s };
  if (same(presentedHash, s.currentHash)) {
    return { ok: true, session: { ...s, previousHashes: [...s.previousHashes, s.currentHash], currentHash: newHash, lastSeenAt: now } };
  }
  if (s.previousHashes.some((h) => same(presentedHash, h))) return { ok: false, reason: "replay", session: { ...s, revoked: true } };
  return { ok: false, reason: "unknown", session: s };
}

export const revoke = (s: Session): Session => ({ ...s, revoked: true });
