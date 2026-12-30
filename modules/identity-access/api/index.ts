// The only entry point other modules may import (architecture rule FF-01). Policy logic is in domain/; this file adds the
// one thing that touches the database: asking app.decide, the access decision enforced next to the data.
import type { Tx } from "../../../libs/tenant-context/src/with-tenant.ts";
import { type Decision, type DecisionKind } from "../domain/decision.ts";
import { isPermission } from "../domain/permissions.ts";

export { evaluate, allowed, DEFAULT_POLICY } from "../domain/decision.ts";
export type { Decision, DecisionKind, AccessContext, Assurance, PermissionPolicy } from "../domain/decision.ts";
export { PERMISSIONS, ROLES, isPermission, permissionsOf } from "../domain/permissions.ts";
export type { Permission } from "../domain/permissions.ts";
export { delegate, authorizeDelegated, MAX_DELEGATION_SECONDS } from "../domain/delegation.ts";
export type { Delegation, DelegateResult } from "../domain/delegation.ts";
export * as privileged from "../domain/privileged-grant.ts";
export { resolveSignIn, GENERIC_REFUSAL, MAX_ASSERTION_AGE_SECONDS } from "../domain/sign-in.ts";
export type { VerifiedAssertion, LinkedIdentity, SignInResult } from "../domain/sign-in.ts";
export * as session from "../domain/session.ts";
export { selectTenant } from "../application/tenant-selection.ts";
export type { SelectionPorts, Selection } from "../application/tenant-selection.ts";

const FROM_DATABASE: readonly DecisionKind[] = ["ALLOW", "DENY", "INVALID_PRINCIPAL", "POLICY_UNAVAILABLE", "REQUIRE_STEP_UP"];

// Fails closed: an unexpected answer, a missing row, or any error (bad token, suspended tenant, lost connection) is
// never ALLOW. Must run inside withTenant so the signed token names the tenant and the principal.
export async function decideInDatabase(tx: Tx, permission: string): Promise<Decision> {
  if (!isPermission(permission)) return { kind: "POLICY_UNAVAILABLE", reason: "unknown permission" };
  try {
    const res = (await tx.query("SELECT app.decide($1) AS decision", [permission])) as { rows?: { decision?: unknown }[] };
    const value = res?.rows?.length === 1 ? res.rows[0]?.decision : undefined;
    const kind = FROM_DATABASE.find((k) => k === value);
    return kind ? { kind, reason: "database decision" } : { kind: "POLICY_UNAVAILABLE", reason: "unrecognised decision" };
  } catch {
    return { kind: "POLICY_UNAVAILABLE", reason: "decision could not be made" };
  }
}

// A denial cannot record itself (the refused statement rolls back), so the caller records it afterwards, in a transaction of its own.
// Only outcomes the database accepts are sent, and a failure to record never changes the refusal the caller already decided on.
const RECORDABLE: readonly DecisionKind[] = ["DENY", "INVALID_PRINCIPAL", "REQUIRE_STEP_UP"];
export async function recordDenial(tx: Tx, permission: string, outcome: DecisionKind): Promise<boolean> {
  if (!isPermission(permission) || !RECORDABLE.includes(outcome)) return false;
  try {
    await tx.query("SELECT identity_audit.record_denial($1, $2)", [permission, outcome]);
    return true;
  } catch {
    return false;
  }
}

export { verifyIdToken } from "../application/oidc-verify.ts";
export type { Jwk, Alg, OidcVerifyConfig, Verified } from "../application/oidc-verify.ts";
export { startLogin, finishLogin, validateClient } from "../application/oidc-flow.ts";
export type { OidcClient, SavedLogin, FetchFn } from "../application/oidc-flow.ts";
export { signIn, refreshSession, signOut } from "../application/sign-in-service.ts";
export type { SignInPorts, RefreshStatus, Opened, Refreshed } from "../application/sign-in-service.ts";
export { createJwksSource } from "../application/jwks.ts";
export type { JwksSource, JwksFetch, JwksOptions } from "../application/jwks.ts";
export { createPgSignInPorts, createPgSessionReader, SQL as SIGN_IN_SQL } from "../infrastructure/pg-session-ports.ts";
export type { Queryable } from "../infrastructure/pg-session-ports.ts";
export { createAuthHandler } from "../infrastructure/http-auth.ts";
export type { AuthHttpConfig, SessionReader } from "../infrastructure/http-auth.ts";
export { createLimiter, createPendingStore } from "../infrastructure/http-guards.ts";
export type { Limiter, PendingStore } from "../infrastructure/http-guards.ts";
export { listMembers, listRoles, inviteMember, changeMemberStatus, assignRole, revokeRole, securityEvents, requirePermission } from "../application/members.ts";
export type { Member, MemberStatus } from "../application/members.ts";
export { createPgDirectory, createPgServiceCredentials, newServiceSecret } from "../infrastructure/pg-directory.ts";
export type { Directory, ServiceCredentials } from "../infrastructure/pg-directory.ts";
export { createIdentityPool } from "../infrastructure/pg-pool.ts";
export type { IdentityPool, IdentityPoolConfig } from "../infrastructure/pg-pool.ts";
