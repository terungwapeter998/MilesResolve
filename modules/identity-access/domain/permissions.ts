// Permission and role catalogue. This MUST equal the catalogue seeded by libs/identity/sql/001_identity_foundation.sql;
// test/catalogue-parity.test.ts parses that file and fails on any difference. The database is the authority at run time.
export const PERMISSIONS = [
  "membership.read",
  "membership.invite",
  "membership.change_status",
  "role.assign",
  "role.revoke",
  "security_event.read",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ROLES: Readonly<Record<string, readonly Permission[]>> = {
  tenant_admin: PERMISSIONS,
  membership_manager: ["membership.read", "membership.invite", "membership.change_status", "role.assign"],
  member: ["membership.read"],
};

export function isPermission(value: unknown): value is Permission {
  return typeof value === "string" && (PERMISSIONS as readonly string[]).includes(value);
}

// Unknown roles contribute nothing: an unrecognised name never widens access.
export function permissionsOf(roles: readonly string[]): Set<Permission> {
  const held = new Set<Permission>();
  for (const role of roles) for (const p of ROLES[role] ?? []) held.add(p);
  return held;
}
