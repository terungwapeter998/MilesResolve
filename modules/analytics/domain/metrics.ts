// The metric registry: the only place a measure is defined. A published definition is never edited; a change of meaning
// is a new version, and metrics.lock.json records each one. The SQL fragments here are constants; no request text joins them.

export type Unit = "count" | "percent" | "minutes" | "milliseconds" | "usd_micros" | "number";
export type Kind = "case" | "action" | "ai_attempt" | "ai_review" | "workflow" | "policy" | "agent" | "sync" | "message" | "continuity"
  | "approval" | "workflow_step" | "evaluation" | "workload" | "assignment";

interface Base { id: string; version: number; name: string; unit: Unit; definition: string; limitations: string }
export type Metric = Base & (
  | { type: "count"; kind: Kind; where: string; dims: readonly string[] }
  | { type: "ratio"; kind: Kind; numerator: string; denominator: string; dims: readonly string[] }
  | { type: "median" | "sum"; kind: Kind; column: "duration_seconds" | "response_seconds" | "amount_micros" | "tokens";
      scale: number; where: string; dims: readonly string[] }
  /** The sum of one quantity over the sum of another, so that large and small groups weigh as they should. */
  | { type: "share"; kind: Kind; where: string; dims: readonly string[] }
  /** One total over another, over the same window. Not an attribution of cost to particular outcomes. */
  | { type: "per"; over: string; under: string; dims: readonly [] });

const CASE = ["priority", "category", "queue", "channel", "language", "origin"] as const;
const AI = ["model", "task"] as const;
const FINISHED_CASE = "state IN ('resolved', 'closed') AND outcome <> 'not_applicable'";
const ATTEMPTED = "outcome IN ('verified_success', 'verified_failure', 'unknown', 'pending_verification')";

export const METRICS: readonly Metric[] = [
  { id: "cases_opened", version: 1, name: "Cases opened", unit: "count", type: "count", kind: "case", where: "true", dims: CASE,
    definition: "Support cases created in the window.", limitations: "A case is not a customer problem: duplicates count until marked." },
  { id: "verified_resolution_rate", version: 1, name: "Verified resolution rate", unit: "percent", type: "ratio", kind: "case",
    numerator: "outcome = 'verified_success'", denominator: FINISHED_CASE, dims: CASE,
    definition: "Of resolved or closed cases opened in the window, those whose accepted resolution is an action recorded as succeeded.",
    limitations: "Resolutions that need no external action can never be verified this way." },
  { id: "evidenced_resolution_rate", version: 1, name: "Evidenced resolution rate", unit: "percent", type: "ratio", kind: "case",
    numerator: "outcome IN ('verified_success', 'customer_confirmed')", denominator: FINISHED_CASE, dims: CASE,
    definition: "As verified resolution, also counting a resolution the customer confirmed.", limitations: "Silence is not confirmation." },
  { id: "reopen_rate", version: 1, name: "Reopen rate", unit: "percent", type: "ratio", kind: "case",
    numerator: "'reopened' = ANY (flags)", denominator: "'was_resolved' = ANY (flags)", dims: CASE,
    definition: "Of cases that were ever resolved, those reopened at least once.", limitations: "A new case for the same problem is not a reopen." },
  { id: "repeat_contact_rate", version: 1, name: "Repeat contact rate", unit: "percent", type: "ratio", kind: "case",
    numerator: "'repeat_contact' = ANY (flags)", denominator: "'customer_known' = ANY (flags)", dims: CASE,
    definition: "Of cases of identified customers, those where the customer had another case opened in the 7 days before.",
    limitations: "Unidentified customers are left out. The earlier case may concern something else." },
  { id: "first_response_median", version: 1, name: "Median time to first response", unit: "minutes", type: "median", kind: "case",
    column: "response_seconds", scale: 1 / 60, where: "response_seconds IS NOT NULL", dims: CASE,
    definition: "Median minutes from case creation to first response, over cases that have one.",
    limitations: "Wall-clock time, not business hours. Unanswered cases are not in the median." },
  { id: "resolution_median", version: 1, name: "Median time to resolution", unit: "minutes", type: "median", kind: "case",
    column: "duration_seconds", scale: 1 / 60, where: "duration_seconds IS NOT NULL AND state IN ('resolved', 'closed')", dims: CASE,
    definition: "Median minutes from creation to resolution, over resolved or closed cases.",
    limitations: "Wall-clock time including waiting. Open cases are not in the median, so recent windows look faster." },
  { id: "sla_breach_rate", version: 1, name: "Service level breach rate", unit: "percent", type: "ratio", kind: "case",
    numerator: "'breached' = ANY (flags)", denominator: "'has_sla' = ANY (flags)", dims: CASE,
    definition: "Of cases with a service level, those that breached first response or resolution.",
    limitations: "Cases without a target are left out. Open cases may still breach." },
  { id: "actions_requested", version: 1, name: "Actions requested", unit: "count", type: "count", kind: "action", where: "true",
    dims: ["operation", "by"], definition: "External actions requested in the window.", limitations: "Includes those refused." },
  { id: "action_success_rate", version: 1, name: "Verified action success rate", unit: "percent", type: "ratio", kind: "action",
    numerator: "outcome = 'verified_success'", denominator: ATTEMPTED, dims: ["operation", "by"],
    definition: "Of actions sent, those recorded as succeeded. Acknowledged, unknown and failed ones stay in the denominator.",
    limitations: "Refused, cancelled and expired actions were never sent and are left out." },
  { id: "action_unknown_rate", version: 1, name: "Unknown outcome rate", unit: "percent", type: "ratio", kind: "action",
    numerator: "outcome = 'unknown'", denominator: ATTEMPTED, dims: ["operation", "by"],
    definition: "Of actions sent, those whose effect is not known.", limitations: "An unknown may later be reconciled, restating the past." },
  { id: "automated_action_share", version: 1, name: "Share of actions from workflows", unit: "percent", type: "ratio", kind: "action",
    numerator: "'automated' = ANY (flags)", denominator: "true", dims: ["operation"],
    definition: "Actions requested by a workflow run, of all requested.", limitations: "Says nothing about whether the automation helped." },
  { id: "ai_attempts", version: 1, name: "Model calls", unit: "count", type: "count", kind: "ai_attempt", where: "true", dims: AI,
    definition: "Requests made to a model.", limitations: "Retries and fallbacks count separately." },
  { id: "ai_failure_rate", version: 1, name: "Model call failure rate", unit: "percent", type: "ratio", kind: "ai_attempt",
    numerator: "outcome IN ('failed', 'unknown')", denominator: "outcome <> 'pending'", dims: AI,
    definition: "Finished calls that did not return a complete answer.", limitations: "A complete answer may still be wrong." },
  { id: "ai_latency_median", version: 1, name: "Median model latency", unit: "milliseconds", type: "median", kind: "ai_attempt",
    column: "duration_seconds", scale: 1000, where: "duration_seconds IS NOT NULL", dims: AI,
    definition: "Median time a model call took.", limitations: "Calls without a measured time are left out." },
  { id: "ai_cost", version: 1, name: "Calculated model cost", unit: "usd_micros", type: "sum", kind: "ai_attempt",
    column: "amount_micros", scale: 1, where: "amount_micros IS NOT NULL", dims: AI,
    definition: "Cost calculated from reported or assumed token use and the recorded price.",
    limitations: "Not the provider's bill. Calls without a price are not included." },
  { id: "ai_rejection_rate", version: 1, name: "AI proposals rejected by people", unit: "percent", type: "ratio", kind: "ai_review",
    numerator: "state = 'rejected'", denominator: "state IN ('approved', 'rejected')", dims: ["proposal"],
    definition: "Of reviewed proposals, those rejected.", limitations: "Edits before use are not counted as corrections." },
  { id: "agent_handoff_rate", version: 1, name: "Agent runs handed to a person", unit: "percent", type: "ratio", kind: "agent",
    numerator: "state IN ('handed_off', 'requires_review')",
    denominator: "state IN ('completed', 'handed_off', 'failed', 'cancelled', 'timed_out', 'requires_review')", dims: [],
    definition: "Of finished agent runs, those that ended with a person.", limitations: "Handing over can be the correct result." },
  { id: "workflow_success_rate", version: 1, name: "Workflow success rate", unit: "percent", type: "ratio", kind: "workflow",
    numerator: "state = 'succeeded'", denominator: "state IN ('succeeded', 'failed', 'cancelled')", dims: ["workflow"],
    definition: "Of finished runs, those that succeeded.", limitations: "A completed workflow is not proof the customer's problem is solved." },
  { id: "workflow_duration_median", version: 1, name: "Median workflow duration", unit: "minutes", type: "median", kind: "workflow",
    column: "duration_seconds", scale: 1 / 60, where: "duration_seconds IS NOT NULL", dims: ["workflow"],
    definition: "Median minutes from start to finish.", limitations: "Runs still going are left out." },
  { id: "policy_refusal_rate", version: 1, name: "Policy refusal rate", unit: "percent", type: "ratio", kind: "policy",
    numerator: "state = 'DENY'", denominator: "true", dims: ["stage"],
    definition: "Send-policy decisions that refused.", limitations: "Covers the reply send policy's decision records only." },
  { id: "sync_failure_rate", version: 1, name: "Connector synchronisation failure rate", unit: "percent", type: "ratio", kind: "sync",
    numerator: "state = 'failed'", denominator: "state IN ('done', 'failed')", dims: ["connector"],
    definition: "Of finished synchronisations, those that failed.", limitations: "Does not say whether the provider or we were at fault." },
  { id: "messages_received", version: 1, name: "Messages received", unit: "count", type: "count", kind: "message", where: "true",
    dims: ["channel"], definition: "Inbound messages stored.", limitations: "Activity, not value. Duplicates are stored once." },
  { id: "quarantine_rate", version: 1, name: "Messages quarantined", unit: "percent", type: "ratio", kind: "message",
    numerator: "state = 'quarantined'", denominator: "true", dims: ["channel"],
    definition: "Received messages that could not be read.", limitations: "" },
  { id: "continuity_review_rate", version: 1, name: "Conversation placements needing review", unit: "percent", type: "ratio",
    kind: "continuity", numerator: "state IN ('MANUAL_REVIEW_REQUIRED', 'CONFLICTING_EVIDENCE')", denominator: "true", dims: ["evidence"],
    definition: "Placement decisions that asked for a person.", limitations: "A low rate does not show placements were right." },
  { id: "ai_cost_per_verified_resolution", version: 1, name: "Model cost per verified resolution", unit: "usd_micros", type: "per",
    over: "ai_cost", under: "verified_resolutions", dims: [],
    definition: "All calculated model cost in the window divided by verified resolutions of cases opened in it.",
    limitations: "A ratio of two totals. It does not show that the spend produced those resolutions." },
  { id: "verified_resolutions", version: 1, name: "Verified resolutions", unit: "count", type: "count", kind: "case",
    where: "outcome = 'verified_success'", dims: CASE, definition: "Cases opened in the window with a verified resolution.",
    limitations: "See verified resolution rate." },
  { id: "open_cases_per_handler", version: 1, name: "Open cases per person handling", unit: "number", type: "share", kind: "workload",
    where: "state = 'assigned'", dims: ["queue"], definition: "Open assigned cases over the people holding them, averaged over daily snapshots.",
    limitations: "Says nothing about how hard the cases are, or about people who hold none. Not a measure of anyone's work." },
  { id: "unassigned_backlog", version: 1, name: "Unassigned open cases per queue", unit: "number", type: "share", kind: "workload",
    where: "state = 'unassigned'", dims: ["queue"], definition: "Open cases nobody holds, averaged over queues and daily snapshots.",
    limitations: "Not the total across queues. Queues with no open case are left out. A snapshot, not the day's peak." },
  { id: "reassignments", version: 1, name: "Cases handed from one person to another", unit: "count", type: "count", kind: "assignment",
    where: "'reassigned' = ANY (flags)", dims: ["queue"], definition: "Assignment changes away from a person who held the case.",
    limitations: "Handing over can be right: shifts, skills, escalation." },
  { id: "approval_delay_median", version: 1, name: "Median time to an approval decision", unit: "minutes", type: "median", kind: "approval",
    column: "duration_seconds", scale: 1 / 60, where: "duration_seconds IS NOT NULL", dims: ["approval", "operation"],
    definition: "Median minutes from the request, or the workflow reaching the step, to each decision.",
    limitations: "Requests never decided are not in the median." },
  { id: "approval_rejection_rate", version: 1, name: "Approvals refused", unit: "percent", type: "ratio", kind: "approval",
    numerator: "state <> 'approved'", denominator: "true", dims: ["approval", "operation"],
    definition: "Decisions that rejected or revoked.", limitations: "" },
  { id: "workflow_step_duration_median", version: 1, name: "Median time in a workflow step", unit: "minutes", type: "median",
    kind: "workflow_step", column: "duration_seconds", scale: 1 / 60, where: "duration_seconds IS NOT NULL", dims: ["workflow", "step", "state"],
    definition: "Median minutes between a step entering a state and the run's next recorded change.",
    limitations: "The current state of a running workflow has no duration yet." },
  { id: "evaluation_pass_rate", version: 1, name: "Evaluation cases passed", unit: "percent", type: "share", kind: "evaluation",
    where: "quantity_of > 0", dims: ["dataset"], definition: "Settled cases passed, over all settled cases of reported runs.",
    limitations: "Mixes models and prompts unless split by dataset, and even then across versions. Pending reviews are left out." },
  { id: "evaluation_runs_failed", version: 1, name: "Evaluation runs that failed", unit: "percent", type: "ratio", kind: "evaluation",
    numerator: "state = 'failed'", denominator: "state IN ('completed', 'partially_completed', 'failed')", dims: ["dataset"],
    definition: "Finished runs that failed to run. Not the same as a model failing cases.", limitations: "" },
];

export const metricOf = (id: string): Metric | undefined => METRICS.find((m) => m.id === id);

/** 95% Wilson score interval for a proportion, in percent. Null when there is nothing to judge. */
export function wilson(successes: number, total: number): [number, number] | null {
  if (total <= 0) return null;
  const z = 1.959963984540054, p = successes / total, z2 = z * z;
  const mid = (p + z2 / (2 * total)) / (1 + z2 / total);
  const half = (z * Math.sqrt((p * (1 - p)) / total + z2 / (4 * total * total))) / (1 + z2 / total);
  const round = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 1000) / 10;
  return [round(mid - half), round(mid + half)];
}

/** One cell of a CSV file. A leading formula character is disarmed so a spreadsheet does not run it. */
export function csvCell(value: unknown): string {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
