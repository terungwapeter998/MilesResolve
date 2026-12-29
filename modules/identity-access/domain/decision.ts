import { isPermission, permissionsOf } from "./permissions.ts";

export type DecisionKind =
  | "ALLOW" | "DENY" | "REQUIRE_APPROVAL" | "REQUIRE_STEP_UP"
  | "INSUFFICIENT_CONTEXT" | "POLICY_UNAVAILABLE" | "INVALID_PRINCIPAL" | "RESOURCE_UNAVAILABLE";
export interface Decision { kind: DecisionKind; reason: string }
export const allowed = (d: Decision): boolean => d.kind === "ALLOW";

export type Assurance = "password" | "mfa";
export interface AccessContext {
  permission: string;
  principalState?: string;
  membershipState?: string;
  tenantState?: string;
  roles?: readonly string[];
  assurance?: Assurance;
  approved?: boolean;
}
// Extra conditions on a permission, beyond holding it. Absent means none.
export type PermissionPolicy = Readonly<Record<string, { stepUp?: boolean; approval?: boolean }>>;
export const DEFAULT_POLICY: PermissionPolicy = {};

const d = (kind: DecisionKind, reason: string): Decision => ({ kind, reason });

// Deterministic and total: every path returns a decision and only a complete, positive chain returns ALLOW.
// Order matches app.decide in the database (unknown permission, then principal, then membership, then roles), with the
// tenant state first because Phase 5 stops every decision for a tenant that is not active.
export function evaluate(ctx: AccessContext, policy: PermissionPolicy = DEFAULT_POLICY): Decision {
  if (!isPermission(ctx.permission)) return d("POLICY_UNAVAILABLE", "unknown permission");
  if (ctx.tenantState === undefined || ctx.principalState === undefined || ctx.membershipState === undefined || ctx.roles === undefined) {
    return d("INSUFFICIENT_CONTEXT", "tenant, principal, membership and roles are all required");
  }
  if (ctx.tenantState !== "active") return d("DENY", "tenant is not active");
  if (ctx.principalState !== "active") return d("INVALID_PRINCIPAL", "principal is not active");
  if (ctx.membershipState !== "active") return d("INVALID_PRINCIPAL", "membership is not active");
  if (!permissionsOf(ctx.roles).has(ctx.permission)) return d("DENY", "permission not held");
  const extra = policy[ctx.permission];
  if (extra?.stepUp && ctx.assurance !== "mfa") return d("REQUIRE_STEP_UP", "stronger authentication required");
  if (extra?.approval && ctx.approved !== true) return d("REQUIRE_APPROVAL", "approval required");
  return d("ALLOW", "permission held");
}
