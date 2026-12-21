import { type Decision } from "./decision.ts";
import { type Permission, isPermission } from "./permissions.ts";

// Time-bound access for a platform operator into one tenant. Nothing here is permanent, nothing is a wildcard, the
// requester cannot approve their own request, and break-glass is shorter and always leaves a review owed.
export type GrantKind = "standard" | "break_glass";
export const MAX_SECONDS: Record<GrantKind, number> = { standard: 8 * 3600, break_glass: 3600 };
export const MIN_REASON_LENGTH = 20;

export interface PrivilegedGrant {
  kind: GrantKind;
  requester: string;
  approver?: string;
  tenantId: string;
  permissions: readonly Permission[];
  reason: string;
  startsAt?: number;
  expiresAt?: number;
  revoked: boolean;
  reviewDue: boolean;
}
export type Result<T> = { ok: true; value: T } | { ok: false; reason: string };

export function request(input: {
  kind: GrantKind; requester: string; tenantId: string; permissions: readonly string[]; reason: string;
}): Result<PrivilegedGrant> {
  const { kind, requester, tenantId, permissions, reason } = input;
  if (!requester || !tenantId) return { ok: false, reason: "requester and a single tenant are required" };
  if (reason.trim().length < MIN_REASON_LENGTH) return { ok: false, reason: "a reason is required" };
  if (permissions.length === 0) return { ok: false, reason: "no permissions requested" };
  const list: Permission[] = [];
  for (const p of permissions) {
    if (!isPermission(p)) return { ok: false, reason: "unknown permission (no wildcards)" };
    if (!list.includes(p)) list.push(p);
  }
  return { ok: true, value: { kind, requester, tenantId, permissions: list, reason, revoked: false, reviewDue: kind === "break_glass" } };
}

// Standard grants need a different person to approve. Break-glass is eligibility-gated and active at once, so it has no
// approver, but it is time-limited and marked for mandatory review.
export function approve(grant: PrivilegedGrant, input: { approver: string; now: number; seconds: number }): Result<PrivilegedGrant> {
  const { approver, now, seconds } = input;
  if (grant.startsAt !== undefined) return { ok: false, reason: "already approved" };
  if (!approver || approver === grant.requester) return { ok: false, reason: "approver must be a different principal" };
  return activate(grant, approver, now, seconds);
}

export function breakGlass(grant: PrivilegedGrant, input: { now: number; seconds: number }): Result<PrivilegedGrant> {
  if (grant.kind !== "break_glass") return { ok: false, reason: "not a break-glass request" };
  return activate(grant, undefined, input.now, input.seconds);
}

function activate(grant: PrivilegedGrant, approver: string | undefined, now: number, seconds: number): Result<PrivilegedGrant> {
  if (!Number.isInteger(seconds) || seconds < 1 || seconds > MAX_SECONDS[grant.kind]) return { ok: false, reason: "invalid duration" };
  const next: PrivilegedGrant = { ...grant, startsAt: now, expiresAt: now + seconds };
  if (approver !== undefined) next.approver = approver;
  return { ok: true, value: next };
}

export const revoke = (grant: PrivilegedGrant): PrivilegedGrant => ({ ...grant, revoked: true });

export function authorizeGrant(input: { grant: PrivilegedGrant; operator: string; tenantId: string; permission: string; now: number }): Decision {
  const { grant: g, operator, tenantId, permission, now } = input;
  const deny = (reason: string): Decision => ({ kind: "DENY", reason });
  if (g.startsAt === undefined || g.expiresAt === undefined) return deny("grant not active");
  if (g.kind === "standard" && g.approver === undefined) return deny("grant not approved");
  if (g.revoked) return deny("grant revoked");
  if (now < g.startsAt || now >= g.expiresAt) return deny("grant outside its time window");
  if (g.requester !== operator) return deny("grant belongs to another operator");
  if (g.tenantId !== tenantId) return deny("grant is for another tenant");
  if (!isPermission(permission) || !g.permissions.includes(permission)) return deny("permission not in grant");
  return { kind: "ALLOW", reason: "active grant" };
}
