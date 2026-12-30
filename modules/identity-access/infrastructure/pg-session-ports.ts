// SQL behind SignInPorts. Every statement is a constant with $n parameters: no value is ever concatenated into SQL. Runs as the
// identity login role (mr_identity), which can touch only principals, external identities and sessions (migrations 001 and 002).
// Row-level work (rotation, replay revocation, expiry) is done by identity.refresh_session in the database, atomically.
import type { LinkedIdentity } from "../domain/sign-in.ts";
import type { RefreshStatus, SignInPorts } from "../application/sign-in-service.ts";
import type { SessionReader } from "./http-auth.ts";

export interface Queryable {
  query(text: string, values?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
export const SQL = {
  findLink:
    "SELECT e.principal_id, e.state AS link_state, p.state AS principal_state FROM identity.external_identity e " +
    "JOIN identity.principal p ON p.id = e.principal_id WHERE e.provider = $1 AND e.subject = $2",
  openSession:
    "INSERT INTO identity.session (principal_id, assurance, absolute_expires_at, idle_seconds, current_hash) " +
    "VALUES ($1, $2, now() + make_interval(secs => $3::int), $4, $5) RETURNING id",
  rotate: "SELECT identity.refresh_session($1::uuid, $2, $3) AS status",
  // Read only, and the same conditions refresh_session applies: current token, not revoked, inside both lifetimes, principal active.
  lookup:
    "SELECT s.principal_id, s.assurance FROM identity.session s JOIN identity.principal p ON p.id = s.principal_id " +
    "WHERE s.id = $1::uuid AND s.current_hash = $2 AND s.revoked_at IS NULL AND s.absolute_expires_at > now() " +
    "AND s.last_seen_at + make_interval(secs => s.idle_seconds) > now() AND p.state = 'active'",
  // set_config in RETURNING is evaluated before the AFTER trigger that logs the end of the session reads it.
  revoke: "UPDATE identity.session SET revoked_at = now() WHERE id = $1::uuid AND current_hash = $2 AND revoked_at IS NULL " +
    "RETURNING id, set_config('mr.session_end', 'logout', true)",
  signInFailed: "INSERT INTO identity.security_log (event_type, detail) VALUES ('signin.failed', $1)",
} as const;

const STATUSES: readonly RefreshStatus[] = ["ok", "replay", "expired", "revoked", "unknown"];
const text = (v: unknown): string => { if (typeof v !== "string" || v === "") throw new Error("unexpected row shape"); return v; };

export function createPgSessionReader(db: Queryable): SessionReader {
  return {
    async lookup(sessionId, presentedHash) {
      const { rows } = await db.query(SQL.lookup, [sessionId, presentedHash]);
      if (rows.length === 0) return undefined;
      if (rows.length > 1) throw new Error("ambiguous session");
      const r = rows[0] as Record<string, unknown>;
      const assurance = r["assurance"];
      if (assurance !== "password" && assurance !== "mfa") throw new Error("unexpected row shape");
      return { principalId: text(r["principal_id"]), assurance };
    },
  };
}

export function createPgSignInPorts(db: Queryable): SignInPorts {
  return {
    async findLink(provider, subject): Promise<LinkedIdentity | undefined> {
      const { rows } = await db.query(SQL.findLink, [provider, subject]);
      if (rows.length === 0) return undefined;
      if (rows.length > 1) throw new Error("ambiguous identity"); // unique (provider, subject) makes this impossible; refuse if it ever happens
      const r = rows[0] as Record<string, unknown>;
      return { principalId: text(r["principal_id"]), linkState: text(r["link_state"]), principalState: text(r["principal_state"]) };
    },
    async openSession(i) {
      const { rows } = await db.query(SQL.openSession, [i.principalId, i.assurance, i.absoluteSeconds, i.idleSeconds, i.refreshHash]);
      if (rows.length !== 1) throw new Error("session not created");
      return text((rows[0] as Record<string, unknown>)["id"]);
    },
    async rotate(sessionId, presentedHash, newHash) {
      const { rows } = await db.query(SQL.rotate, [sessionId, presentedHash, newHash]);
      const status = rows.length === 1 ? (rows[0] as Record<string, unknown>)["status"] : undefined;
      const known = STATUSES.find((s) => s === status);
      if (!known) throw new Error("unexpected refresh status"); // anything unrecognised is an error, never a success
      return known;
    },
    async revoke(sessionId, presentedHash) {
      const { rows } = await db.query(SQL.revoke, [sessionId, presentedHash]);
      return rows.length === 1;
    },
    async recordFailure(reason) {
      await db.query(SQL.signInFailed, [reason]);
    },
  };
}
