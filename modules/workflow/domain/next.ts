// What the runner should do with a run, from what is true of its current step. The database checks every move again.
export type Step =
  | { kind: "action"; operation: string }
  | { kind: "approval"; approvals: number; expiresMinutes: number }
  | { kind: "wait"; minutes: number };

export type RunState = "running" | "waiting_action" | "waiting_approval" | "waiting_time" | "needs_attention" | "succeeded" | "failed" | "cancelled";

export interface Facts {
  state: RunState;
  step: Step | undefined; // undefined past the last step
  due: boolean;           // the wait is over, or the approval deadline has passed
  operationState: string | null;
  approved: number;
  rejected: number;
}

export type Move = { to: RunState; advance: boolean; code: string | null };

const move = (to: RunState, advance = false, code: string | null = null): Move => ({ to, advance, code });
const DEAD = ["denied", "rejected", "cancelled", "expired", "failed"];

/** Null means nothing to do yet. */
export function next(f: Facts): Move | null {
  switch (f.state) {
    case "running":
      if (!f.step) return move("succeeded");
      return move(f.step.kind === "action" ? "waiting_action" : f.step.kind === "approval" ? "waiting_approval" : "waiting_time");
    case "waiting_time":
      return f.due ? move("running", true) : null;
    case "waiting_approval":
      if (f.rejected > 0) return move("failed", false, "step_rejected");
      if (f.step?.kind === "approval" && f.approved >= f.step.approvals) return move("running", true);
      return f.due ? move("failed", false, "approval_expired") : null;
    case "waiting_action":
    case "needs_attention":
      if (f.operationState === "succeeded") return move("running", true);
      if (f.operationState !== null && DEAD.includes(f.operationState)) return move("failed", false, `action_${f.operationState}`);
      return f.operationState === "unknown" && f.state === "waiting_action" ? move("needs_attention", false, "action_unknown") : null;
    default:
      return null;
  }
}
