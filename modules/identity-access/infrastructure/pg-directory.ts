// What needs the identity role rather than a tenant token: finding or creating the principal behind a provider's subject, and
// service credentials. Constant statements with $n parameters only, as in pg-session-ports.
import { createHash, randomBytes } from "node:crypto";
import type { Queryable } from "./pg-session-ports.ts";

const SQL = {
  provision: "SELECT identity.provision_human($1, $2) AS id",
  subjects:
    "SELECT principal_id, subject FROM identity.external_identity WHERE provider = $1 AND principal_id = ANY ($2::uuid[]) AND state = 'active'",
  isService: "SELECT 1 AS one FROM identity.principal WHERE id = $1::uuid AND kind = 'service' AND state = 'active'",
  verifyCredential:
    "SELECT c.principal_id FROM identity.service_credential c JOIN identity.principal p ON p.id = c.principal_id " +
    "WHERE c.id = $1::uuid AND c.secret_hash = $2 AND c.revoked_at IS NULL AND c.expires_at > now() " +
    "AND p.state = 'active' AND p.kind = 'service'",
  refused: "INSERT INTO identity.security_log (event_type, detail) VALUES ('service.refused', $1)",
} as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const digest = (secret: string) => createHash("sha256").update(secret).digest("hex");

export interface Directory {
  /** The principal for this provider subject, created if there is none. Refused if it was unlinked or disabled. */
  provisionHuman(provider: string, subject: string): Promise<string>;
  subjects(provider: string, principalIds: readonly string[]): Promise<Map<string, string>>;
  isActiveService(principalId: string): Promise<boolean>;
}
export interface ServiceCredentials {
  /** The service principal a presented `<credential id>.<secret>` proves, else undefined. */
  verify(credential: string): Promise<string | undefined>;
  refused(reason: string): Promise<void>;
}

export function createPgDirectory(db: Queryable): Directory {
  return {
    async provisionHuman(provider, subject) {
      const id = (await db.query(SQL.provision, [provider, subject])).rows[0]?.["id"];
      if (typeof id !== "string") throw new Error("principal was not created");
      return id;
    },
    async subjects(provider, principalIds) {
      const { rows } = await db.query(SQL.subjects, [provider, principalIds]);
      return new Map(rows.map((r) => [String(r["principal_id"]), String(r["subject"])]));
    },
    async isActiveService(principalId) {
      return (await db.query(SQL.isService, [principalId])).rows.length === 1;
    },
  };
}

export function createPgServiceCredentials(db: Queryable): ServiceCredentials {
  return {
    async verify(credential) {
      const dot = credential.indexOf(".");
      const id = credential.slice(0, dot), secret = credential.slice(dot + 1);
      if (dot < 1 || !UUID.test(id) || secret.length < 32 || secret.length > 128) return undefined;
      const principal = (await db.query(SQL.verifyCredential, [id, digest(secret)])).rows[0]?.["principal_id"];
      return typeof principal === "string" ? principal : undefined;
    },
    async refused(reason) {
      await db.query(SQL.refused, [reason]);
    },
  };
}

/** A new secret and the only thing about it that is stored. The secret is shown once, by whoever issues it. */
export function newServiceSecret(): { secret: string; hash: string } {
  const secret = randomBytes(32).toString("base64url");
  return { secret, hash: digest(secret) };
}
