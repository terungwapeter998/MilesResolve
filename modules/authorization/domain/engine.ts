// Phase 16: the authorization decision. Pure: it is given facts and returns an outcome with its reasons. It grants nothing;
// the database checks everything again before a grant is made or used. The order below is the order of the checks, and a
// later positive result never skips an earlier refusal.
import { assess, type Assessment, type Registered, type Rule } from "./risk.ts";

export const ENGINE_VERSION = "authorization-engine-1";

export type Outcome =
  | "PERMIT" | "CONDITIONALLY_PERMITTED" | "DENY" | "REQUIRES_STEP_UP_AUTHENTICATION" | "REQUIRES_HUMAN_APPROVAL"
  | "REQUIRES_ADDITIONAL_EVIDENCE" | "REQUIRES_SECOND_APPROVER" | "REQUIRES_SEPARATION_OF_DUTIES" | "INDETERMINATE"
  | "POLICY_CONFLICT" | "AUTHORIZATION_SERVICE_UNAVAILABLE" | "EXPIRED_AUTHORIZATION" | "INVALID_CONTEXT";

export type Access = "ALLOW" | "DENY" | "REQUIRE_STEP_UP" | "INVALID_PRINCIPAL" | "POLICY_UNAVAILABLE";

export interface Facts {
  operation: Registered | null;
  rule: Rule | null;
  principalKind: string;
  delegated: boolean;
  access: Access; // the platform's own access decision (app.decide): roles, operator grants, delegation
  mfa: boolean;
  resourceExists: boolean;
  isRequester: boolean; // for an action: whether this principal asked for it
  amountMinor: number | null;
  businessProblem: string | null; // from app.authz_business_problem; null when none is needed or it supports the operation
  businessConditional: boolean;
  approvals: number; // qualifying approvals already given
}

export interface Evaluation { outcome: Outcome; reasons: string[]; risk: Assessment | null }

const BUSINESS: Record<string, Outcome> = {
  business_decision_missing: "REQUIRES_ADDITIONAL_EVIDENCE",
  business_decision_unrelated: "INVALID_CONTEXT",
  business_decision_expired: "EXPIRED_AUTHORIZATION",
  business_decision_conflict: "POLICY_CONFLICT",
  business_decision_rejected: "DENY",
  business_decision_unsettled: "INDETERMINATE",
  business_decision_withdrawn: "INDETERMINATE",
};

export function evaluate(f: Facts): Evaluation {
  if (!f.operation) return { outcome: "INVALID_CONTEXT", reasons: ["unknown_operation"], risk: null };
  const risk = assess(f.operation, f.rule, f);
  const say = (outcome: Outcome, ...reasons: string[]): Evaluation => ({ outcome, reasons, risk });

  if (f.access === "INVALID_PRINCIPAL") return say("DENY", "principal_not_active_member");
  if (f.access === "POLICY_UNAVAILABLE") return say("INDETERMINATE", "permission_unknown");
  if (f.access === "DENY") return say("DENY", "missing_permission");
  if (!f.resourceExists) return say("INVALID_CONTEXT", "no_such_resource");
  if (f.rule && !f.rule.enabled) return say("DENY", "disabled_by_workspace_rule");
  if (f.principalKind !== "human" && (!f.operation.machineAllowed || risk.level >= 3)) return say("DENY", "machine_not_allowed");
  if (f.operation.resourceType === "action" && !f.isRequester) return say("REQUIRES_SEPARATION_OF_DUTIES", "not_the_requester");
  if (f.businessProblem) return say(BUSINESS[f.businessProblem] ?? "INDETERMINATE", f.businessProblem);
  if (f.access === "REQUIRE_STEP_UP" || (risk.mfa && !f.mfa)) return say("REQUIRES_STEP_UP_AUTHENTICATION", "second_factor_needed");
  if (f.approvals < risk.approvals) {
    return say(f.approvals === 0 ? "REQUIRES_HUMAN_APPROVAL" : "REQUIRES_SECOND_APPROVER",
      `approvals:${f.approvals}_of_${risk.approvals}`);
  }
  if (f.businessConditional) return say("CONDITIONALLY_PERMITTED", "business_conditions_apply");
  return say("PERMIT", "all_checks_passed");
}
