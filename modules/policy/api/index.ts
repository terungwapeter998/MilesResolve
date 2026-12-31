// The only entry point (FF-01). Phase 15: the rules live in the database (app.send_refusals); this reads and changes the policy.
export { sendPolicy, setSendPolicy, decisionsFor, type SendPolicy } from "../infrastructure/store.ts";
export { operationTypes, setOperationRule, operationDecisions, type OperationRule } from "../infrastructure/operations.ts";
