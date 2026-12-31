// Phase 16: the risk taxonomy and what each level demands. Pure and deterministic. The database computes the same minimum
// (app.authz_minimum) and applies whichever is stricter, so a mistake here can only ask for more.
export const RISK = ["informational", "low", "moderate", "high", "critical"] as const;
export type RiskName = (typeof RISK)[number];
export type RiskLevel = 0 | 1 | 2 | 3 | 4;

export interface Rule {
  version: number;
  enabled: boolean;
  minRisk: number;
  minApprovals: number;
  requireMfa: boolean;
  highAmountMinor: number | null;
  criticalAmountMinor: number | null;
  businessDecisionType: string | null;
  enforce: boolean;
}

export interface Registered {
  operation: string;
  resourceType: string;
  permission: string;
  riskFloor: RiskLevel;
  privileged: boolean;
  machineAllowed: boolean;
}

export interface Assessment { level: RiskLevel; name: RiskName; factors: string[]; approvals: number; mfa: boolean }

/** A model's opinion is not an input: only the registry, the workspace's rule and facts read from records. */
export function assess(op: Registered, rule: Rule | null, facts: { amountMinor: number | null; principalKind: string; delegated: boolean }): Assessment {
  let level: number = op.riskFloor;
  const factors = [`floor:${RISK[op.riskFloor]}`];
  const raise = (to: number, why: string) => {
    if (to > level) level = to;
    factors.push(why);
  };
  if (rule && rule.minRisk > op.riskFloor) raise(rule.minRisk, `workspace_minimum:${RISK[rule.minRisk as RiskLevel]}`);
  const amount = facts.amountMinor;
  if (amount !== null && rule?.criticalAmountMinor != null && amount >= rule.criticalAmountMinor) raise(4, "amount_critical");
  else if (amount !== null && rule?.highAmountMinor != null && amount >= rule.highAmountMinor) raise(3, "amount_high");
  if (op.privileged) factors.push("privileged_operation");
  if (facts.principalKind !== "human") factors.push("machine_principal");
  if (facts.delegated) factors.push("delegated");
  const approvals = Math.max(rule?.minApprovals ?? 0, level >= 4 ? 2 : level === 3 ? 1 : 0);
  return { level: level as RiskLevel, name: RISK[level as RiskLevel], factors, approvals, mfa: (rule?.requireMfa ?? false) || level >= 3 };
}
