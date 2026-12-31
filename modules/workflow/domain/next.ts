// What the runner should do with a run, from what is true of its current step. The database checks every move again.
export type Step =
  | { kind: "action"; operation: string; compensate?: string }
  | { kind: "approval"; approvals: number; expiresMinutes: number }
  | { kind: "wait"; minutes: number }
  | { kind: "decision"; decisionType: string; timeoutMinutes: number }
  | { kind: "signal"; signal: string; timeoutMinutes: number; onTimeout: "fail" | "continue" }
  | { kind: "task"; title: string; timeoutMinutes: number; onTimeout: "fail" | "continue" };

export type RunState = "running" | "waiting_action" | "waiting_approval" | "waiting_time" | "waiting_decision" | "waiting_signal"
  | "waiting_task" | "needs_attention" | "succeeded" | "failed" | "cancelled";

export interface Facts {
  state: RunState;
  step: Step | undefined; // undefined past the last step
  due: boolean;           // the wait is over, or the step's deadline has passed
  operationState: string | null;
  approved: number;
  rejected: number;
  overdue?: boolean;               // the run's own deadline has passed
  decisionOutcome?: string | null; // Phase 15's latest outcome for this run and step type
  signalled?: boolean;
  taskOutcome?: "done" | "declined" | null;
}

export type Move = { to: RunState; advance: boolean; code: string | null };

const move = (to: RunState, advance = false, code: string | null = null): Move => ({ to, advance, code });
const DEAD = ["denied", "rejected", "cancelled", "expired", "failed"];
const IN_FLIGHT = ["executing", "retrying", "unknown"];

/** Null means nothing to do yet. */
export function next(f: Facts): Move | null {
  // A deadline ends a run, but never by calling something that may have happened a failure.
  if (f.overdue && !["succeeded", "failed", "cancelled"].includes(f.state) && !(f.state === "running" && !f.step)) {
    if (f.operationState !== null && IN_FLIGHT.includes(f.operationState)) {
      return f.state === "waiting_action" ? move("needs_attention", false, "deadline_outcome_open") : follow(f);
    }
    if (f.operationState !== "succeeded") return move("failed", false, "deadline_passed");
  }
  return follow(f);
}

function follow(f: Facts): Move | null {
  switch (f.state) {
    case "running":
      if (!f.step) return move("succeeded");
      return move(f.step.kind === "wait" ? "waiting_time" : (`waiting_${f.step.kind}` as RunState));
    case "waiting_time":
      return f.due ? move("running", true) : null;
    case "waiting_approval":
      if (f.rejected > 0) return move("failed", false, "step_rejected");
      if (f.step?.kind === "approval" && f.approved >= f.step.approvals) return move("running", true);
      return f.due ? move("failed", false, "approval_expired") : null;
    case "waiting_decision":
      if (f.decisionOutcome === "APPROVED_BY_POLICY" || f.decisionOutcome === "CONDITIONALLY_ELIGIBLE") return move("running", true);
      if (f.decisionOutcome === "REJECTED_BY_POLICY") return move("failed", false, "decision_rejected");
      // Anything unsettled keeps waiting: it is never taken as yes.
      return f.due ? move("failed", false, "decision_timeout") : null;
    case "waiting_signal":
      if (f.signalled) return move("running", true);
      if (!f.due || f.step?.kind !== "signal") return null;
      return f.step.onTimeout === "continue" ? move("running", true) : move("failed", false, "signal_timeout");
    case "waiting_task":
      if (f.taskOutcome === "done") return move("running", true);
      if (f.taskOutcome === "declined") return move("failed", false, "task_declined");
      if (!f.due || f.step?.kind !== "task") return null;
      return f.step.onTimeout === "continue" ? move("running", true) : move("failed", false, "task_timeout");
    case "waiting_action":
    case "needs_attention":
      if (f.operationState === "succeeded") return move("running", true);
      if (f.operationState !== null && DEAD.includes(f.operationState)) return move("failed", false, `action_${f.operationState}`);
      return f.operationState === "unknown" && f.state === "waiting_action" ? move("needs_attention", false, "action_unknown") : null;
    default:
      return null;
  }
}
