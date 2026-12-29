import { type Decision } from "./decision.ts";
import { type Permission, isPermission } from "./permissions.ts";

// A delegation lets an agent or service act for an initiating principal. It can only narrow: the scope must be a subset of
// what the initiator holds when it is created, and every use is checked again against what the initiator holds now.
export const MAX_DELEGATION_SECONDS = 3600;

export interface Delegation {
  initiator: string;
  agent: string;
  tenantId: string;
  scope: readonly Permission[];
  expiresAt: number;
  revoked: boolean;
}
export type DelegateResult = { ok: true; delegation: Delegation } | { ok: false; reason: string };

export function delegate(input: {
  initiator: string; agent: string; tenantId: string;
  initiatorHolds: ReadonlySet<Permission>; requested: readonly string[]; now: number; ttlSeconds: number;
}): DelegateResult {
  const { initiator, agent, tenantId, initiatorHolds, requested, now, ttlSeconds } = input;
  if (!initiator || !agent || !tenantId) return { ok: false, reason: "initiator, agent and tenant are required" };
  if (initiator === agent) return { ok: false, reason: "an agent cannot be its own initiator" };
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > MAX_DELEGATION_SECONDS) return { ok: false, reason: "invalid lifetime" };
  if (requested.length === 0) return { ok: false, reason: "empty scope" };
  const scope: Permission[] = [];
  for (const p of requested) {
    if (!isPermission(p)) return { ok: false, reason: "unknown permission in scope" };
    if (!initiatorHolds.has(p)) return { ok: false, reason: "scope exceeds the initiator's own permissions" };
    if (!scope.includes(p)) scope.push(p);
  }
  return { ok: true, delegation: { initiator, agent, tenantId, scope, expiresAt: now + ttlSeconds, revoked: false } };
}

// The agent's authority for one action: inside the delegated scope AND still held by the initiator, in this tenant, unexpired.
export function authorizeDelegated(input: {
  delegation: Delegation; agent: string; tenantId: string; permission: string;
  initiatorHoldsNow: ReadonlySet<Permission>; now: number;
}): Decision {
  const { delegation: g, agent, tenantId, permission, initiatorHoldsNow, now } = input;
  const deny = (reason: string): Decision => ({ kind: "DENY", reason });
  if (g.revoked) return deny("delegation revoked");
  if (now >= g.expiresAt) return deny("delegation expired");
  if (g.agent !== agent) return deny("delegation belongs to another agent");
  if (g.tenantId !== tenantId) return deny("delegation is for another tenant");
  if (!isPermission(permission)) return { kind: "POLICY_UNAVAILABLE", reason: "unknown permission" };
  if (!g.scope.includes(permission)) return deny("outside delegated scope");
  if (!initiatorHoldsNow.has(permission)) return deny("initiator no longer holds the permission");
  return { kind: "ALLOW", reason: "delegated and still held by the initiator" };
}
