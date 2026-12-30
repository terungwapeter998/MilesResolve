// Operator commands for identity: platform roles, privileged and break-glass grants, sessions, principals, service
// credentials and the tenant lifecycle. Usage and configuration: deploy/README.md.
//
// Who is acting comes from a live second-factor session (MR_OPERATOR_SESSION_ID and MR_OPERATOR_SESSION_SECRET_FILE), never
// from an argument, so nobody can request or approve in another person's name. The two platform-role commands work without
// one, because somebody has to give the first role: the database password is the authority for those. The database enforces
// the rules for every command.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import type pg from "pg";
import { createPgSessionReader, newServiceSecret } from "../../modules/identity-access/api/index.ts";
import { env, pool } from "../shared/runtime.ts";

type Query = (text: string, values?: unknown[]) => Promise<Record<string, any>[]>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const [command = "", ...args] = process.argv.slice(2);

let identityPool: pg.Pool | undefined, platformPool: pg.Pool | undefined;
const identity = () => (identityPool ??= pool("mr_identity"));
const platform = () => (platformPool ??= pool("mr_platform"));

async function transaction<T>(db: pg.Pool, work: (q: Query) => Promise<T>): Promise<T> {
  const client = await db.connect();
  const q: Query = async (text, values) => (await client.query(text, values)).rows;
  try {
    await client.query("BEGIN");
    const out = await work(q);
    await client.query("COMMIT");
    return out;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
/** A change on the identity role, attributed to `actor` in the identity log. */
const change = <T>(actor: string | undefined, work: (q: Query) => Promise<T>) =>
  transaction(identity(), async (q) => {
    if (actor) await q("SELECT set_config('mr.actor', $1, true)", [actor]);
    return work(q);
  });
const read = async (text: string, values?: unknown[]) => (await identity().query(text, values)).rows as Record<string, any>[];

async function acting(...roles: ("operator" | "grant_approver")[]): Promise<string> {
  const secret = readFileSync(env("MR_OPERATOR_SESSION_SECRET_FILE"), "utf8").trim();
  const found = await createPgSessionReader(identity() as unknown as Parameters<typeof createPgSessionReader>[0])
    .lookup(env("MR_OPERATOR_SESSION_ID"), createHash("sha256").update(secret).digest("hex"));
  if (!found || found.assurance !== "mfa") throw new Error("a live second-factor session is required");
  const held = await read("SELECT role FROM identity.platform_role WHERE principal_id = $1 AND revoked_at IS NULL AND role = ANY ($2)",
    [found.principalId, roles]);
  if (held.length === 0) throw new Error(`this needs the platform role ${roles.join(" or ")}`);
  return found.principalId;
}
const sessionActor = async () => process.env.MR_OPERATOR_SESSION_ID ? acting("operator", "grant_approver") : undefined;

const usage = (text: string): never => { throw new Error(`usage: identity-admin ${command} ${text}`); };
const id = (value: string | undefined, text: string) => (value && UUID.test(value) ? value : usage(text));
const count = (value: string | undefined, text: string) => (value && /^[1-9][0-9]{0,5}$/.test(value) ? Number(value) : usage(text));
const words = (value: string | undefined, text: string) => (value?.trim() ? value.trim() : usage(text));
const platformRole = (value: string | undefined) =>
  value === "operator" || value === "grant_approver" ? value : usage("<principal id> operator|grant_approver");
const one = (rows: Record<string, any>[], missing: string) => {
  if (rows.length === 0) throw new Error(missing);
  return rows[0]!;
};
const print = (rows: Record<string, any>[]) => {
  for (const row of rows) process.stdout.write(`${JSON.stringify(row)}\n`);
  if (rows.length === 0) process.stdout.write("none\n");
};

const GRANT = "id, kind, requester, approver, tenant_id, permissions, reason, requested_at, starts_at, expires_at, revoked_at, reviewed_at";

async function setTenant(to: string, tenantId: string, reason: string, confirmKey?: string) {
  const actor = await acting("operator");
  await transaction(platform(), async (q) => {
    const tenant = one(await q("SELECT idempotency_key, state, lifecycle_version FROM platform.tenant WHERE id = $1", [tenantId]), "no such tenant");
    if (confirmKey !== undefined && tenant.idempotency_key !== confirmKey) throw new Error("the key does not match this tenant");
    // The lifecycle history names the database user; the person goes into the reason.
    await q("SELECT platform.transition_tenant($1, $2, $3, $4)", [tenantId, to, `${reason} [by ${actor}]`, tenant.lifecycle_version]);
    process.stdout.write(`${tenantId}: ${tenant.state} -> ${to}\n`);
  });
}

const commands: Record<string, () => Promise<unknown>> = {
  "find-principal": async () => print(await read(
    "SELECT e.principal_id, e.state AS link, p.state, p.kind FROM identity.external_identity e " +
    "JOIN identity.principal p ON p.id = e.principal_id WHERE e.provider = $1 AND e.subject = $2",
    [words(args[0], "<provider> <subject>"), words(args[1], "<provider> <subject>")])),

  "grant-platform-role": async () => {
    const who = id(args[0], "<principal id> operator|grant_approver"), role = platformRole(args[1]);
    print(await change(await sessionActor(), (q) =>
      q("INSERT INTO identity.platform_role (principal_id, role) VALUES ($1, $2) RETURNING id, principal_id, role", [who, role])));
  },
  "revoke-platform-role": async () => {
    const who = id(args[0], "<principal id> operator|grant_approver"), role = platformRole(args[1]);
    one(await change(await sessionActor(), (q) => q(
      "UPDATE identity.platform_role SET revoked_at = now() WHERE principal_id = $1 AND role = $2 AND revoked_at IS NULL RETURNING id",
      [who, role])), "that role is not held");
  },

  "request-grant": async () => {
    const text = "<tenant id> <reason> <permission>...";
    const tenant = id(args[0], text), reason = words(args[1], text), permissions = args.length > 2 ? args.slice(2) : usage(text);
    const me = await acting("operator");
    print(await change(me, (q) => q(
      "INSERT INTO identity.privileged_grant (kind, requester, tenant_id, permissions, reason) VALUES ('standard', $1, $2, $3, $4) RETURNING id",
      [me, tenant, permissions, reason])));
  },
  "break-glass": async () => {
    const text = "<tenant id> <minutes, at most 60> <incident and reason> <permission>...";
    const tenant = id(args[0], text), minutes = count(args[1], text), reason = words(args[2], text);
    const permissions = args.length > 3 ? args.slice(3) : usage(text);
    const me = await acting("operator");
    print(await change(me, (q) => q(
      "INSERT INTO identity.privileged_grant (kind, requester, tenant_id, permissions, reason, expires_at) " +
      "VALUES ('break_glass', $1, $2, $3, $4, now() + make_interval(mins => $5::int)) RETURNING id, expires_at",
      [me, tenant, permissions, reason, minutes])));
    process.stdout.write("BREAK-GLASS IS OPEN. Tell a second person now; a review is owed (review-grant).\n");
  },
  "approve-grant": async () => {
    const text = "<grant id> <minutes, at most 480>";
    const grant = id(args[0], text), minutes = count(args[1], text);
    const me = await acting("grant_approver");
    print([one(await change(me, (q) => q(
      "UPDATE identity.privileged_grant SET approver = $2, expires_at = now() + make_interval(mins => $3::int) " +
      `WHERE id = $1 AND approver IS NULL AND kind = 'standard' AND revoked_at IS NULL RETURNING ${GRANT}`,
      [grant, me, minutes])), "no grant is waiting for approval under that id")]);
  },
  "revoke-grant": async () => {
    const grant = id(args[0], "<grant id>");
    const me = await acting("operator", "grant_approver");
    one(await change(me, (q) => q(
      "UPDATE identity.privileged_grant SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING id", [grant])),
      "no unrevoked grant has that id");
  },
  "review-grant": async () => {
    const grant = id(args[0], "<grant id>");
    const me = await acting("grant_approver");
    one(await change(me, (q) => q(
      "UPDATE identity.privileged_grant SET reviewed_at = now() " +
      "WHERE id = $1 AND kind = 'break_glass' AND reviewed_at IS NULL AND requester <> $2 RETURNING id", [grant, me])),
      "no break-glass grant of somebody else is waiting for review under that id");
  },
  "grants": async () => print(await read(
    `SELECT ${GRANT} FROM identity.privileged_grant WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > now()) ORDER BY requested_at`)),
  "report-unreviewed": async () => print(await read(
    `SELECT ${GRANT} FROM identity.privileged_grant WHERE kind = 'break_glass' AND reviewed_at IS NULL ORDER BY requested_at`)),

  "disable-principal": async () => {
    const who = id(args[0], "<principal id>");
    const me = await acting("operator");
    one(await change(me, async (q) => {
      await q("SELECT set_config('mr.session_end', 'principal_disabled', true)");
      return q("UPDATE identity.principal SET state = 'disabled' WHERE id = $1 AND state = 'active' RETURNING id", [who]);
    }), "no active principal has that id");
    process.stdout.write("disabled, which is final; sessions and service credentials are revoked\n");
  },
  "sessions": async () => print(await read(
    "SELECT id, assurance, issued_at, last_seen_at, absolute_expires_at, revoked_at FROM identity.session " +
    "WHERE principal_id = $1 ORDER BY issued_at DESC LIMIT 100", [id(args[0], "<principal id>")])),
  "revoke-session": () => revokeSessions("id", id(args[0], "<session id>")),
  "revoke-sessions": () => revokeSessions("principal_id", id(args[0], "<principal id>")),

  "create-service": async () => {
    const me = await acting("operator");
    print(await change(me, (q) => q("INSERT INTO identity.principal (kind) VALUES ('service') RETURNING id AS principal_id")));
  },
  "issue-credential": async () => {
    const text = "<service principal id> <days until it expires> <label>";
    const who = id(args[0], text), days = count(args[1], text), label = words(args[2], text);
    const me = await acting("operator");
    const { secret, hash } = newServiceSecret();
    const made = one(await change(me, (q) => q(
      "INSERT INTO identity.service_credential (principal_id, secret_hash, label, expires_at) " +
      "VALUES ($1, $2, $3, now() + make_interval(days => $4::int)) RETURNING id, expires_at", [who, hash, label, days])), "not issued");
    process.stdout.write(`credential (shown once): ${made.id}.${secret}\nexpires: ${new Date(made.expires_at).toISOString()}\n`);
  },
  "credentials": async () => print(await read(
    "SELECT id, label, created_at, expires_at, revoked_at FROM identity.service_credential WHERE principal_id = $1 ORDER BY created_at",
    [id(args[0], "<service principal id>")])),
  "revoke-credential": async () => {
    const credential = id(args[0], "<credential id>");
    const me = await acting("operator");
    one(await change(me, (q) => q(
      "UPDATE identity.service_credential SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL RETURNING id", [credential])),
      "no live credential has that id");
  },

  "log": async () => {
    await acting("operator", "grant_approver");
    print(await read(
      "SELECT id::text, occurred_at, event_type, principal_id, actor, tenant_id, ref_id, detail FROM identity.security_log " +
      "WHERE $1::uuid IS NULL OR principal_id = $1 ORDER BY id DESC LIMIT 200", [args[0] ? id(args[0], "[principal id]") : null]));
  },

  "tenant": async () => print((await platform().query(
    "SELECT id, idempotency_key, display_name, state, lifecycle_version FROM platform.tenant WHERE id = $1",
    [id(args[0], "<tenant id>")])).rows),
  "suspend-tenant": () => setTenant("suspended", id(args[0], "<tenant id> <reason>"), words(args[1], "<tenant id> <reason>")),
  "reactivate-tenant": () => setTenant("active", id(args[0], "<tenant id> <reason>"), words(args[1], "<tenant id> <reason>")),
  // Termination cannot be undone, so it takes the tenant's key as well. No data is deleted by either step.
  "terminate-tenant": () => {
    const text = "<tenant id> <tenant key, to confirm> <reason>";
    return setTenant("terminating", id(args[0], text), words(args[2], text), words(args[1], text));
  },
  "finish-termination": () => {
    const text = "<tenant id> <tenant key, to confirm> <reason>";
    return setTenant("terminated", id(args[0], text), words(args[2], text), words(args[1], text));
  },
};

async function revokeSessions(column: "id" | "principal_id", value: string) {
  const me = await acting("operator");
  const ended = await change(me, async (q) => {
    await q("SELECT set_config('mr.session_end', 'operator', true)");
    return q(`UPDATE identity.session SET revoked_at = now() WHERE ${column} = $1 AND revoked_at IS NULL RETURNING id`, [value]);
  });
  process.stdout.write(`sessions revoked: ${ended.length}\n`);
}

try {
  const run = Object.hasOwn(commands, command) ? commands[command] : undefined;
  if (!run) throw new Error(`commands: ${Object.keys(commands).join(", ")}`);
  await run();
} catch (error) {
  process.stderr.write(`${(error as Error).message}\n`);
  process.exitCode = 1;
} finally {
  await Promise.all([identityPool?.end(), platformPool?.end()]);
}
