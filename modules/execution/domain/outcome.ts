// What a delivery attempt established. The rule: "failed" only when it is certain nothing was accepted; otherwise "unknown",
// which is never retried by the platform.

/** `not_sent`: we know no bytes reached the destination. `no_answer`: they may have. */
export type Sent = { status: number } | { error: "not_sent" | "no_answer"; code: string };
export interface Verdict { state: "succeeded" | "failed" | "unknown"; code: string; status: number | null }

/** Client errors that do not say the request was refused: the receiver may have acted, or may yet. */
const AMBIGUOUS = new Set([408, 409, 425]);

export function classify(sent: Sent): Verdict {
  if ("error" in sent) return { state: sent.error === "not_sent" ? "failed" : "unknown", code: sent.code, status: null };
  const { status } = sent;
  if (status >= 200 && status < 300) return { state: "succeeded", code: "accepted", status };
  if (status >= 400 && status < 500 && !AMBIGUOUS.has(status)) return { state: "failed", code: refusedMessage(status), status };
  return { state: "unknown", code: `http_${status}`, status }; // includes redirects and every server error
}

export const refusedMessage = (status: number) => (status === 429 ? "rate_limited" : `refused_${status}`);
