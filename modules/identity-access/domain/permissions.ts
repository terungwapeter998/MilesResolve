// Permission and role catalogue. This MUST equal the catalogue seeded by libs/identity/sql/001_identity_foundation.sql;
// and the migrations that add to it (libs/customer/sql/001, libs/ai-runtime/sql/001, libs/knowledge/sql/001,
// libs/policy/sql/001 and 003, libs/evaluation/sql/001 and 002, libs/authorization/sql/001, libs/workflow/sql/002); test/catalogue-parity.test.ts fails on any difference. The database is the authority at run time.
export const PERMISSIONS = [
  "membership.read",
  "membership.invite",
  "membership.change_status",
  "role.assign",
  "role.revoke",
  "security_event.read",
  "customer.read",
  "customer.read_sensitive",
  "customer.write",
  "customer.verify",
  "customer.merge",
  "customer.erase",
  "customer.administer",
  "ai.use",
  "ai.read",
  "ai.review",
  "ai.administer",
  "knowledge.read",
  "knowledge.write",
  "knowledge.publish",
  "action.read",
  "action.request",
  "action.approve",
  "policy.manage",
  "evaluation.read",
  "evaluation.annotate",
  "evaluation.adjudicate",
  "evaluation.approve",
  "evaluation.run",
  "evaluation.publish",
  "evaluation.held_out",
  "decision_policy.read",
  "decision_policy.author",
  "decision_policy.approve",
  "decision_policy.publish",
  "decision.evaluate",
  "decision.attest",
  "decision.read",
  "authorization.read",
  "authorization.request",
  "authorization.approve",
  "authorization.administer",
  "workflow.operate",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const ROLES: Readonly<Record<string, readonly Permission[]>> = {
  tenant_admin: PERMISSIONS,
  membership_manager: ["membership.read", "membership.invite", "membership.change_status", "role.assign"],
  member: ["membership.read"],
  support_agent: ["customer.read", "customer.write", "ai.use", "ai.read", "ai.review", "knowledge.read", "action.read", "action.request",
    "decision.evaluate", "authorization.request", "workflow.operate"],
  authorization_approver: ["authorization.read", "authorization.approve"],
  authorization_admin: ["authorization.read", "authorization.administer"],
  identity_steward: ["customer.read", "customer.read_sensitive", "customer.write", "customer.verify", "customer.merge"],
  knowledge_editor: ["knowledge.read", "knowledge.write"],
  knowledge_publisher: ["knowledge.read", "knowledge.publish"],
  action_approver: ["action.read", "action.approve", "ai.read"],
  evaluation_author: ["evaluation.read", "evaluation.annotate", "evaluation.run"],
  evaluation_lead: ["evaluation.read", "evaluation.adjudicate", "evaluation.approve", "evaluation.publish"],
  evaluation_reviewer: ["evaluation.read", "evaluation.annotate", "evaluation.held_out"],
  policy_author: ["decision_policy.read", "decision_policy.author"],
  policy_approver: ["decision_policy.read", "decision_policy.approve", "decision_policy.publish", "decision.read"],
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
