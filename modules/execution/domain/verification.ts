// What the receiving system says became of an action, and what that is allowed to change. An acknowledgement is not an
// outcome, silence is not a failure, and a later contradicting answer is flagged rather than believed.

export type Reported = "completed" | "failed" | "pending" | "not_found" | "unreadable";
export interface Status { result: Reported; reference: string | null }

const REFERENCE = /^[A-Za-z0-9_.:/-]{1,200}$/;
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The status answer of the signed_https contract: {"id", "status", "reference"?}. Anything else establishes nothing. */
export function parseStatus(id: string, httpStatus: number, body: Uint8Array): Status {
  const unreadable: Status = { result: "unreadable", reference: null };
  if (httpStatus !== 200) return unreadable; // including 404: a wrong address is not "it never happened"
  const answer = parseAnswer(body);
  if (!answer || answer.id !== id) return unreadable; // an answer about something else
  const { status, reference } = answer;
  if (status !== "completed" && status !== "failed" && status !== "pending" && status !== "not_found") return unreadable;
  return { result: status, reference: typeof reference === "string" && REFERENCE.test(reference) ? reference : null };
}

/** A callback body: the same shape, naming the action. Null when it cannot be used. */
export function parseCallback(body: Uint8Array): { id: string; result: "completed" | "failed" | "pending"; reference: string | null } | null {
  const answer = parseAnswer(body);
  if (!answer || typeof answer.id !== "string" || !ID.test(answer.id)) return null;
  const { status, reference } = answer;
  if (status !== "completed" && status !== "failed" && status !== "pending") return null;
  return { id: answer.id, result: status, reference: typeof reference === "string" && REFERENCE.test(reference) ? reference : null };
}

function parseAnswer(body: Uint8Array): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
    return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

export type Checked = "accepted" | "unknown" | "succeeded" | "failed";

/** `to` null: nothing changes. `contradiction`: a settled outcome is now disputed and a person should look. */
export function judge(state: Checked, result: Reported): { to: "succeeded" | "failed" | null; contradiction: boolean } {
  const settled = result === "completed" ? "succeeded" : result === "failed" ? "failed" : null;
  if (state === "succeeded" || state === "failed") return { to: null, contradiction: settled !== null && settled !== state };
  return { to: settled, contradiction: false };
}

export const MAX_CHECKS = 20;

/** Seconds until the next lookup: doubling from 30 s to an hour, spread by up to a fifth so that checks do not arrive together. */
export function nextCheckSeconds(attempt: number, random: () => number = Math.random): number {
  const base = Math.min(30 * 2 ** Math.min(Math.max(attempt, 1) - 1, 10), 3600);
  return Math.round(base * (1 + 0.2 * random()));
}
