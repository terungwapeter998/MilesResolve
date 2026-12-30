// Members and roles of the current tenant, and its security events. Everything runs inside withTenant: who may do what is
// decided by the triggers of migrations 001 to 006, not here. Reads ask app.require first, because row security on these
// tables only separates tenants.
import type { Tx } from "../../../libs/tenant-context/src/with-tenant.ts";

export interface Member {
  id: string;
  principalId: string;
  kind: string;
  principalState: string;
  status: string;
  createdAt: Date;
  roles: { id: string; role: string }[];
}
export type MemberStatus = "active" | "suspended" | "revoked";

const rows = async <R = Record<string, unknown>>(tx: Tx, text: string, values: unknown[] = []) =>
  ((await tx.query(text, values)) as { rows: R[] }).rows;
const one = async (tx: Tx, missing: string, text: string, values: unknown[]) => {
  const found = await rows<{ id: string }>(tx, text, values);
  if (found.length !== 1) throw new Error(missing);
  return { id: found[0]!.id };
};

export async function requirePermission(tx: Tx, permission: string): Promise<void> {
  await tx.query("SELECT app.require($1)", [permission]);
}

export async function listMembers(tx: Tx): Promise<Member[]> {
  await requirePermission(tx, "membership.read");
  return rows<Member>(tx,
    `SELECT m.id, m.principal_id AS "principalId", p.kind, p.state AS "principalState", m.status, m.created_at AS "createdAt",
       coalesce(json_agg(json_build_object('id', r.id, 'role', r.role) ORDER BY r.role) FILTER (WHERE r.id IS NOT NULL), '[]') AS roles
     FROM app.membership m
     JOIN identity.principal p ON p.id = m.principal_id
     LEFT JOIN app.role_assignment r ON r.tenant_id = m.tenant_id AND r.membership_id = m.id AND r.state = 'active'
     GROUP BY m.tenant_id, m.id, p.kind, p.state
     ORDER BY m.created_at, m.id LIMIT 500`);
}

export async function listRoles(tx: Tx): Promise<string[]> {
  await requirePermission(tx, "membership.read");
  return (await rows<{ name: string }>(tx, "SELECT name FROM identity.role ORDER BY name")).map((r) => r.name);
}

/** A new membership always starts as invited; somebody other than the person makes it active. */
export async function inviteMember(tx: Tx, principalId: string): Promise<{ id: string }> {
  return one(tx, "membership was not created",
    "INSERT INTO app.membership (tenant_id, principal_id) VALUES (app.current_tenant(), $1) RETURNING id", [principalId]);
}

export async function changeMemberStatus(tx: Tx, membershipId: string, status: MemberStatus): Promise<{ id: string }> {
  return one(tx, "no such member", "UPDATE app.membership SET status = $2 WHERE id = $1 RETURNING id", [membershipId, status]);
}

export async function assignRole(tx: Tx, membershipId: string, role: string): Promise<{ id: string }> {
  return one(tx, "role was not assigned",
    "INSERT INTO app.role_assignment (tenant_id, membership_id, role) VALUES (app.current_tenant(), $1, $2) RETURNING id",
    [membershipId, role]);
}

export async function revokeRole(tx: Tx, assignmentId: string): Promise<{ id: string }> {
  return one(tx, "no such role assignment",
    "UPDATE app.role_assignment SET state = 'revoked' WHERE id = $1 AND state = 'active' RETURNING id", [assignmentId]);
}

/** The tenant's security events and the platform events that concern this tenant (operator grants), newest first. */
export async function securityEvents(tx: Tx): Promise<{ events: unknown[]; platform: unknown[] }> {
  await requirePermission(tx, "security_event.read");
  const events = await rows(tx,
    `SELECT id::text, occurred_at AS "at", event_type AS "type", actor_principal AS "actor", subject_membership AS "subject",
       detail, on_behalf_of AS "onBehalfOf" FROM app.security_event ORDER BY id DESC LIMIT 200`);
  const platform = await rows(tx,
    `SELECT id::text, occurred_at AS "at", event_type AS "type", principal_id AS "principal", actor, detail
     FROM identity.security_log WHERE tenant_id = app.current_tenant() ORDER BY id DESC LIMIT 100`);
  return { events, platform };
}
