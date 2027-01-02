// What a provider must be able to do for its resources to be managed, and what one failed attempt means. Nothing here knows
// a vendor; an adapter translates into these shapes and receives the credential only for the call it is making.
import { ProviderFailure, effectOf, type FailureCategory } from "./providers.ts";

export type CheckResult = "valid" | "authentication_failed" | "unreachable";

export interface ResourceProvider {
  readonly code: string;
  /** Must not place a call or buy anything. */
  checkCredential(secrets: string[], signal: AbortSignal): Promise<CheckResult>;
  /** The same key must never make a second resource. */
  create(request: { idempotencyKey: string; type: string; region: string }, secrets: string[], signal: AbortSignal): Promise<{ externalRef: string }>;
  /** What an earlier create with this key made, or null. How a lost answer is resolved without creating again. */
  find(idempotencyKey: string, secrets: string[], signal: AbortSignal): Promise<{ externalRef: string } | null>;
  inspect(externalRef: string, secrets: string[], signal: AbortSignal): Promise<"present" | "absent">;
  /** Releasing what is already gone succeeds. */
  release(externalRef: string, secrets: string[], signal: AbortSignal): Promise<void>;
}

export type AttemptEnd =
  | { state: "failed"; failure: string }
  | { state: "requested"; failure: string; delaySeconds: number }
  | { state: "reconciliation_required"; failure: string };

/**
 * After a failed attempt: try again later when nothing can have happened, or when asking again is how one finds out
 * (the next attempt looks before it creates); give up only on a plain refusal.
 */
export function afterFailure(category: FailureCategory, attempt: number): AttemptEnd {
  const delaySeconds = Math.min(3600, 30 * 2 ** Math.min(attempt, 7));
  if (category === "rejected" || category === "authentication") return { state: "failed", failure: category };
  if (effectOf(category) === "unknown" || category === "not_sent" || category === "rate_limited" || category === "overloaded") {
    return { state: "requested", failure: category, delaySeconds };
  }
  return { state: "reconciliation_required", failure: category };
}

export const categoryOf = (error: unknown, signal: AbortSignal): FailureCategory =>
  error instanceof ProviderFailure ? error.category : signal.aborted ? "timeout" : "connection_lost";
