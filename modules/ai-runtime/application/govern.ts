// What a person in a tenant sees and decides. The database enforces who may; reads check their permission here.
import { rows, type Tx } from "./run.ts";

export interface PolicyInput {
  enabled: boolean; providers: string[]; maxClassification: string; maxRetentionDays: number | null;
  monthlyBudgetMicros: number; maxRequestMicros: number; automaticTriage: boolean;
  automaticInterpretation?: boolean; // left as it was when not given
  automaticCitedReply?: boolean;     // likewise
  maxRequestsPerDay?: number | null; // likewise; null removes the quota
  mediaInput?: boolean;              // likewise: images and audio
  responseCache?: boolean;           // likewise; switching it off removes what was kept
  conversationSummaries?: boolean;   // likewise
}
const read = (tx: Tx) => tx.query("SELECT app.require('ai.read')");

export async function overview(tx: Tx) {
  await read(tx);
  const policy = rows(await tx.query(
    `SELECT enabled, providers, max_classification AS "maxClassification", max_retention_days AS "maxRetentionDays",
       monthly_budget_micros::float8 AS "monthlyBudgetMicros", max_request_micros::float8 AS "maxRequestMicros",
       automatic_triage AS "automaticTriage", automatic_interpretation AS "automaticInterpretation",
       automatic_cited_reply AS "automaticCitedReply",
       max_requests_per_day AS "maxRequestsPerDay", media_input AS "mediaInput", response_cache AS "responseCache",
       conversation_summaries AS "conversationSummaries", version FROM app.ai_policy`))[0] ?? null;
  const usage = rows(await tx.query(
    `SELECT model, count(*)::int AS requests, count(*) FILTER (WHERE outcome <> 'ok')::int AS failed,
       sum(coalesce(cost_micros, reserved_micros))::float8 AS "costMicros", sum(input_tokens)::float8 AS "inputTokens",
       sum(output_tokens)::float8 AS "outputTokens", count(*) FILTER (WHERE estimated)::int AS estimated,
       round(avg(latency_ms))::int AS "averageMs"
     FROM app.ai_attempt WHERE started_at >= date_trunc('month', now()) GROUP BY model ORDER BY model`));
  const tasks = rows(await tx.query(
    `SELECT id, task, status, outcome, routing, created_at AS "createdAt" FROM app.ai_task ORDER BY created_at DESC LIMIT 30`));
  const broken = rows<{ seq: string | null }>(await tx.query("SELECT app.ai_ledger_broken_at() AS seq"))[0]!.seq;
  return { policy, usage, tasks, ledger: { intact: broken === null, brokenAt: broken } };
}

export async function setPolicy(tx: Tx, p: PolicyInput): Promise<void> {
  await tx.query(
    `INSERT INTO app.ai_policy (tenant_id, enabled, providers, max_classification, max_retention_days, monthly_budget_micros,
       max_request_micros, automatic_triage, automatic_interpretation, automatic_cited_reply)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, $7, coalesce($8::boolean, false), coalesce($9::boolean, false))
     ON CONFLICT (tenant_id) DO UPDATE SET enabled = $1, providers = $2, max_classification = $3, max_retention_days = $4,
       monthly_budget_micros = $5, max_request_micros = $6, automatic_triage = $7,
       automatic_interpretation = coalesce($8::boolean, app.ai_policy.automatic_interpretation),
       automatic_cited_reply = coalesce($9::boolean, app.ai_policy.automatic_cited_reply)`,
    [p.enabled, p.providers, p.maxClassification, p.maxRetentionDays, p.monthlyBudgetMicros, p.maxRequestMicros, p.automaticTriage, p.automaticInterpretation ?? null,
      p.automaticCitedReply ?? null]);
  // Left alone unless the caller says; null removes the quota.
  if (p.maxRequestsPerDay !== undefined) await tx.query("UPDATE app.ai_policy SET max_requests_per_day = $1", [p.maxRequestsPerDay]);
  if (p.mediaInput !== undefined) await tx.query("UPDATE app.ai_policy SET media_input = $1", [p.mediaInput]);
  if (p.responseCache !== undefined) await tx.query("UPDATE app.ai_policy SET response_cache = $1", [p.responseCache]);
  if (p.conversationSummaries !== undefined) {
    await tx.query("UPDATE app.ai_policy SET conversation_summaries = $1", [p.conversationSummaries]);
  }
}

export async function pendingProposals(tx: Tx) {
  await read(tx);
  return rows(await tx.query(
    `SELECT id, kind, payload, risk, risk_reasons AS "riskReasons", receipt_id AS "receiptId", created_at AS "createdAt"
     FROM app.ai_proposal WHERE state = 'pending' AND payload IS NOT NULL ORDER BY (risk = 'high') DESC, created_at LIMIT 50`));
}

/** Takes back a task no worker has started. */
export async function cancelTask(tx: Tx, taskId: string): Promise<void> {
  const done = rows(await tx.query(
    "UPDATE app.ai_task SET status = 'denied', outcome = 'cancelled', finished_at = now() WHERE id = $1 AND status = 'queued' RETURNING 1",
    [taskId]));
  if (done.length === 0) throw new Error("no such queued task");
}

/** Replies a person approved for any of these messages, newest first. */
export async function approvedReplies(tx: Tx, receiptIds: readonly string[], limit = 3): Promise<string[]> {
  if (receiptIds.length === 0) return [];
  return rows<{ reply: string }>(await tx.query(
    `SELECT payload ->> 'reply' AS reply FROM app.ai_proposal
     WHERE receipt_id = ANY ($1::uuid[]) AND state = 'approved' AND payload ->> 'reply' IS NOT NULL
     ORDER BY created_at DESC LIMIT $2`, [receiptIds, limit])).map((r) => r.reply);
}

/** Approval records a judgement. Nothing is sent or changed because of it: the platform has no operation that would. */
export async function decide(tx: Tx, proposalId: string, approve: boolean, reason: string): Promise<void> {
  const done = rows(await tx.query("UPDATE app.ai_proposal SET state = $2, review_reason = $3 WHERE id = $1 AND state = 'pending' RETURNING 1",
    [proposalId, approve ? "approved" : "rejected", reason]));
  if (done.length === 0) throw new Error("no such pending proposal");
}

/** The model side of one task: the correlation id that ties it to events, and every request made for it. */
export async function taskTrace(tx: Tx, taskId: string) {
  await read(tx);
  const task = rows(await tx.query(
    `SELECT task, status, outcome, correlation_id AS "correlationId", routing, created_at AS "createdAt", started_at AS "startedAt",
       finished_at AS "finishedAt" FROM app.ai_task WHERE id = $1`, [taskId]))[0];
  if (!task) throw new Error("no such task");
  const attempts = rows(await tx.query(
    `SELECT id, call_kind AS "callKind", route_version AS "routeVersion", prompt_version AS "promptVersion",
       model, outcome, input_tokens AS "inputTokens", output_tokens AS "outputTokens", estimated,
       coalesce(cost_micros, reserved_micros)::float8 AS "costMicros", latency_ms AS "latencyMs", started_at AS "startedAt"
     FROM app.ai_attempt WHERE task_id = $1 ORDER BY started_at`, [taskId]));
  const draft = rows(await tx.query("SELECT state, risk, reviewed_at AS \"reviewedAt\" FROM app.ai_proposal WHERE task_id = $1", [taskId]))[0] ?? null;
  return { task, attempts, draft };
}
