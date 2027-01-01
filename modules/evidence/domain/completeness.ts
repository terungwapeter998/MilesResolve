// How much of one action's history the ledger can show. It never fills a gap: what is missing is listed.
import type { EvidenceRecord, Finding } from "./chain.ts";

export type Completeness = "complete" | "complete_with_gaps" | "incomplete" | "contradictory" | "integrity_compromised" | "unverifiable";

const fields = (r: EvidenceRecord): Record<string, unknown> => {
  if (r.payload === null) return {};
  try { return JSON.parse(r.payload) as Record<string, unknown>; } catch { return {}; }
};

export function assessExecution(records: readonly EvidenceRecord[], facts: { findings: readonly Finding[]; waiting: number; checkpointed: boolean }) {
  const missing: string[] = [], gaps: string[] = [], contradictions: string[] = [];
  const of = (producer: string) => records.filter((r) => r.producer === producer);
  const requested = of("operation.requested")[0];
  const states = of("operation.state");
  const final = states.at(-1)?.subjectState ?? requested?.subjectState ?? null;
  const dispatched = of("operation.dispatch").length;

  if (dispatched > 0) {
    const needed = Number(requested ? fields(requested).approvals_required ?? 0 : 0);
    const approvers = new Set(of("operation.approval").map(fields).filter((f) => f.decision === "approved").map((f) => f.decided_by));
    if (approvers.size < needed) missing.push(`approvals: ${approvers.size} of ${needed} recorded`);
    if (of("operation.answer").length < dispatched && final !== "unknown" && final !== "executing") missing.push("an answer to a send");
  }
  if (final === "succeeded" || final === "failed") {
    const last = states.at(-1);
    if (last?.authority === "verified_outcome" && of("operation.provider").length === 0) missing.push("what the provider reported");
    if (last?.authority === "acknowledgement") gaps.push("acknowledged by the receiver, not verified");
    if (last?.authority === "human_assertion" && of("operation.attestation").length === 0 && !fields(last).reconciled_by) {
      missing.push("who established the outcome");
    }
  } else if (final === "unknown" || final === "accepted") {
    gaps.push(`the outcome is not established (${final})`);
  }
  if (states.some((r) => fields(r).contradicted === true)) contradictions.push("the receiver disputed a settled outcome");
  const reported = new Set([...of("operation.provider"), ...of("operation.callback")].map((r) => fields(r).result));
  if (reported.has("completed") && reported.has("failed")) contradictions.push("the receiver reported both completed and failed");
  if (records.some((r) => r.erased)) gaps.push("some content has been erased; its digest remains");
  if (facts.waiting > 0) missing.push(`${facts.waiting} record(s) not yet sealed`);
  if (!facts.checkpointed) gaps.push("the latest records are not yet covered by a signed checkpoint");

  let completeness: Completeness;
  if (facts.findings.length > 0) completeness = "integrity_compromised";
  else if (contradictions.length > 0) completeness = "contradictory";
  else if (!requested) completeness = "unverifiable"; // before the ledger, or its capture was off
  else if (missing.length > 0) completeness = "incomplete";
  else completeness = gaps.length > 0 ? "complete_with_gaps" : "complete";
  if (!requested) missing.push("the request itself");
  return { completeness, missing, gaps, contradictions, state: final };
}
