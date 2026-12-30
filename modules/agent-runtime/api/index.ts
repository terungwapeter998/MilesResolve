// The only entry point other modules and apps may import (FF-01).
export { TOOLS, eligible, registry, badArguments, type Tool, type Registry, type Category, type Shape } from "../domain/tools.ts";
export { LIMITS, canMove, validatePlan, type RunState, type Step, type PlanProblem } from "../domain/run.ts";
export { execute, type Ports, type Outcome, type Result } from "../application/execute.ts";
export { createRun, moveRun, cancelRequested, blockedTools, beginStep, endStep, listRuns, cancelRun } from "../infrastructure/store.ts";
