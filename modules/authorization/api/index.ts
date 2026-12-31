// Phase 16 public surface: whether a principal may perform an operation, and the approvals and grants around that.
export { evaluate, ENGINE_VERSION, type Outcome, type Facts, type Evaluation } from "../domain/engine.ts";
export { assess, RISK, type Rule, type Registered, type Assessment } from "../domain/risk.ts";
export { fingerprint, InvalidParameters, type Operation } from "../domain/fingerprint.ts";
export {
  authorize, operations, decisions, decisionDetail, requestApproval, approvalRequests, claimRequest, cancelRequest, vote,
  issueGrant, consumeGrant, grants, revokeGrant, rules, setRule, authorizationStats, IdempotencyConflict,
  type AuthorizationRequest, type RuleInput,
} from "../infrastructure/store.ts";
