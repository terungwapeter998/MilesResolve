// The lifecycle of a call. It says nothing about any business operation: a call that ends completes nothing else.
// The database enforces the same table (platform.voice_transition); the voice database suite fails if they differ.

export const STATES = ["created", "initializing", "ringing", "connected", "active", "interrupted", "transferring",
  "terminating", "completed", "failed", "cancelled", "unknown"] as const;
export type SessionState = (typeof STATES)[number];

export const TRANSITIONS: Readonly<Record<SessionState, readonly SessionState[]>> = {
  created: ["initializing", "cancelled", "failed"],
  initializing: ["ringing", "connected", "terminating", "failed", "cancelled", "unknown"],
  ringing: ["connected", "terminating", "failed", "cancelled", "unknown"],
  connected: ["active", "terminating", "failed", "unknown"],
  active: ["interrupted", "transferring", "terminating", "failed", "unknown"],
  interrupted: ["active", "transferring", "terminating", "failed", "unknown"],
  transferring: ["active", "terminating", "completed", "failed", "unknown"],
  terminating: ["completed", "failed", "unknown"],
  unknown: ["ringing", "connected", "active", "completed", "failed"],
  completed: [], failed: [], cancelled: [],
};

export const canMove = (from: SessionState, to: SessionState) => TRANSITIONS[from].includes(to);
export const isTerminal = (state: SessionState) => TRANSITIONS[state].length === 0;

/** What may be claimed about a call: "unknown" is neither success nor failure and must be reconciled. */
export function outcomeOf(state: SessionState): "succeeded" | "failed" | "pending" | "reconciliation_required" {
  if (state === "completed") return "succeeded";
  if (state === "failed" || state === "cancelled") return "failed";
  return state === "unknown" ? "reconciliation_required" : "pending";
}
