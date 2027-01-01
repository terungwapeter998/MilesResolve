// The only entry point (FF-01). Phase 15 has two parts: the outbound-action rules, which live in the database
// (app.send_refusals, app.operation_refusals), and decision policies, which the engine here evaluates.
export { documentProblems, type PolicyDocument, type Context as DecisionContext } from "../domain/document.ts";
export { evaluate, runPolicyTests, ENGINE_VERSION, InvalidFact, type Fact as DecisionFact, type Version, type Result,
  type Outcome as DecisionOutcome } from "../domain/evaluate.ts";
export { createDraft, editDraft, validatePolicy, testPolicy, submitPolicy, returnPolicy, approvePolicy, publishPolicy, suspendPolicy,
  resumePolicy, retirePolicy, policies, policyDetail, decide, decisions, decisionRecord, replayDecision, simulate, impact, coverage,
  decisionStats, type DecisionRequest, type Decision, type Scenario } from "../infrastructure/decisions.ts";
export { sendPolicy, setSendPolicy, decisionsFor, dependencyCatalog, type SendPolicy } from "../infrastructure/store.ts";
export { operationTypes, setOperationRule, operationDecisions, type OperationRule } from "../infrastructure/operations.ts";
