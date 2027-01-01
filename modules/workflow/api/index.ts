// The only entry point (FF-01). Phase 17: versioned steps and their runs.
export { next, type Facts, type Move, type RunState, type Step } from "../domain/next.ts";
export { defineWorkflow, listWorkflows, workflowHistory, startWorkflow, cancelWorkflow, eraseWorkflowArguments, openRuns, lockRun, applyMove,
  waitFacts, recordFault, retryRun, sendSignal, claimTask, releaseTask, completeTask, suspendRun, terminateRun, compensateRun,
  releaseVersion, retireWorkflow, workflowWork, workflowStats, moveRun, type LockedRun } from "../infrastructure/store.ts";
