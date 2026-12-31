// Executes a scheduled run: bounded parallelism, a money limit, cancellation, and a record of every case before anything is
// sent for it. No database transaction is held while a model is called. What a case is run against is supplied by the host.
import { casesOf, runOf, rows, type RunRow, type Tx } from "./store.ts";
import { check, judgeInput, outcome, type Judgement, type Output } from "../domain/score.ts";
import type { EvalCase } from "../domain/case.ts";

export interface Spent { inputTokens: number; outputTokens: number; costMicros: number }
/** The system under evaluation. It must have no effect outside the evaluation workspace. */
export interface Target {
  /** The most one case can cost; 0 when nothing is billed. */
  worstMicros(c: EvalCase): number;
  execute(c: EvalCase, signal: AbortSignal): Promise<Output & Spent>;
}
export interface Judge {
  worstMicros(c: EvalCase): number;
  assess(input: string, signal: AbortSignal): Promise<Spent & { judgement: Judgement | null }>;
}
export interface Deps {
  inTenant<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
  target: Target;
  judge?: Judge;
  log(name: string, fields?: Record<string, string | number>): void;
  now?: () => number;
}
export interface Limits { budgetMicros: number; concurrency: number; caseTimeoutMs: number; maxMillis: number }
export const limitsOf = (config: Record<string, unknown>): Limits => {
  const n = (key: string, fallback: number, max: number) => {
    const v = config[key] ?? fallback;
    if (typeof v !== "number" || !Number.isFinite(v) || v < 0 || v > max) throw new Error(`${key} must be a number from 0 to ${max}`);
    return v;
  };
  return { budgetMicros: n("budgetMicros", 0, 1e9), concurrency: Math.max(1, Math.floor(n("concurrency", 2, 8))),
    caseTimeoutMs: n("caseTimeoutMs", 120_000, 300_000), maxMillis: n("maxMillis", 3_600_000, 14_400_000) };
};

const LEASE = "5 minutes";
/** After this many in a row the system is taken to be down, and the rest of the run is left unexecuted. */
const GIVE_UP_AFTER = 5;
const MAX_OUTPUT_BYTES = 16_000;

/** Takes the run if nobody else is working on it. Cases a dead process had started are not sent again. */
async function claim(tx: Tx, runId: string): Promise<RunRow> {
  const taken = rows(await tx.query(
    `UPDATE app.eval_run SET status = 'running', heartbeat_at = now() WHERE id = $1 AND NOT cancel_requested
       AND (status IN ('scheduled', 'partially_completed') OR (status = 'running' AND heartbeat_at < now() - interval '${LEASE}')) RETURNING 1`,
    [runId]));
  if (taken.length === 0) throw new Error("the run is finished, cancelled or being worked on");
  await tx.query(
    `UPDATE app.eval_item SET status = 'infrastructure_failed', failure = 'submission_unknown' WHERE run_id = $1 AND status = 'started'`, [runId]);
  return runOf(tx, runId);
}

export async function execute(deps: Deps, runId: string): Promise<{ status: string; code: string | null }> {
  const run = await deps.inTenant((tx) => claim(tx, runId));
  const limits = limitsOf(run.config);
  const { cases, done, already } = await deps.inTenant(async (tx) => ({
    cases: await casesOf(tx, run.dataset, run.version, "execute"),
    done: new Set(rows<{ caseId: string }>(await tx.query(`SELECT case_id AS "caseId" FROM app.eval_item WHERE run_id = $1`, [runId]))
      .map((r) => r.caseId)),
    already: rows<{ spent: number }>(await tx.query("SELECT coalesce(sum(cost_micros), 0)::float8 AS spent FROM app.eval_item WHERE run_id = $1", [runId]))[0]!.spent,
  }));
  const todo = cases.filter((c) => !done.has(c.id));
  const now = deps.now ?? Date.now, started = now();
  let next = 0, spent = already, held = 0, failures = 0;
  let stop: string | null = null;

  async function one(c: EvalCase, reserved: number): Promise<void> {
    const claimed = await deps.inTenant(async (tx) => rows(await tx.query(
      `INSERT INTO app.eval_item (tenant_id, run_id, case_id, status, severity) VALUES (app.current_tenant(), $1, $2, 'started', '')
       ON CONFLICT (tenant_id, run_id, case_id) DO NOTHING RETURNING 1`, [runId, c.id])).length > 0);
    if (!claimed) return;
    const record = (status: string, failure: string | null, output: unknown, scores: unknown, latency: number, s: Spent) =>
      deps.inTenant(async (tx) => {
        const text = output === null ? null : JSON.stringify(output);
        await tx.query(
          `UPDATE app.eval_item SET status = $3, failure = $4, output = $5, scores = $6, latency_ms = $7, input_tokens = $8,
             output_tokens = $9, cost_micros = $10 WHERE run_id = $1 AND case_id = $2 AND status = 'started'`,
          [runId, c.id, status, failure, text === null || Buffer.byteLength(text) <= MAX_OUTPUT_BYTES ? text : JSON.stringify({ truncated: true }),
            scores === null ? null : JSON.stringify(scores), Math.round(latency), s.inputTokens, s.outputTokens, Math.round(s.costMicros)]);
        await tx.query("UPDATE app.eval_run SET heartbeat_at = now() WHERE id = $1", [runId]);
      });

    const began = now();
    const total: Spent = { inputTokens: 0, outputTokens: 0, costMicros: 0 };
    const addUp = (s: Spent) => { total.inputTokens += s.inputTokens; total.outputTokens += s.outputTokens; total.costMicros += s.costMicros; };
    let out: Output & Spent;
    try {
      out = await deps.target.execute(c, AbortSignal.timeout(limits.caseTimeoutMs));
      addUp(out);
      failures = 0;
    } catch (error) {
      // The target failed to run the case. That is not a wrong answer, and what may have been billed is kept against the budget.
      failures++;
      spent += reserved;
      const code = String((error as { category?: string }).category ?? "execution_failed").replace(/[^a-z0-9_]/g, "_").slice(0, 60);
      await record("infrastructure_failed", code, null, null, now() - began, { inputTokens: 0, outputTokens: 0, costMicros: reserved });
      deps.log("evaluation.case_failed", { code });
      if (failures >= GIVE_UP_AFTER) stop ??= "target_unavailable";
      return;
    }
    const latency = now() - began;
    const kept = { value: out.value, rejected: out.rejected, ...(out.ranked ? { ranked: out.ranked.slice(0, 20) } : {}),
      ...(out.tools ? { tools: out.tools } : {}), ...(out.value === null ? {} : { text: out.text.slice(0, 4000) }) };
    const scores = check(c, out);
    if (c.rubric !== undefined && scores.checks.every((k) => k.passed)) {
      try {
        if (!deps.judge) throw new Error("no judge");
        const judged = await deps.judge.assess(judgeInput(c, out.text), AbortSignal.timeout(limits.caseTimeoutMs));
        addUp(judged);
        if (!judged.judgement) throw new Error("malformed judgement");
        scores.judge = judged.judgement;
      } catch {
        // A person can still settle it when no judge was configured; a judge that failed is an evaluator failure.
        if (deps.judge) {
          spent += total.costMicros;
          await record("evaluator_failed", "judge_failed", kept, scores, latency, total);
          return;
        }
      }
    }
    spent += total.costMicros;
    const result = outcome(c, scores);
    await record(result.status, result.failure ?? null, kept, scores, latency, total);
  }

  async function worker(): Promise<void> {
    while (!stop && next < todo.length) {
      const c = todo[next++]!;
      if ((await deps.inTenant((tx) => runOf(tx, runId))).cancelRequested) { stop = "cancelled"; break; }
      if (now() - started > limits.maxMillis) { stop = "time_limit"; break; }
      const reserved = deps.target.worstMicros(c) + (c.rubric !== undefined ? deps.judge?.worstMicros(c) ?? 0 : 0);
      if (spent + held + reserved > limits.budgetMicros) { stop = "budget_exceeded"; break; }
      held += reserved;
      try { await one(c, reserved); } finally { held -= reserved; }
    }
  }
  const workers = await Promise.allSettled(Array.from({ length: Math.min(limits.concurrency, todo.length || 1) }, worker));
  if (workers.some((w) => w.status === "rejected")) stop ??= "persistence_failure";

  return deps.inTenant(async (tx) => {
    const { evaluated, total } = rows<{ evaluated: number; total: number }>(await tx.query(
      `SELECT count(*) FILTER (WHERE i.status IN ('passed', 'failed', 'pending_review'))::int AS evaluated, max(r.case_count) AS total
       FROM app.eval_run r LEFT JOIN app.eval_item i ON i.tenant_id = r.tenant_id AND i.run_id = r.id WHERE r.id = $1`, [runId]))[0]!;
    const status = evaluated === total ? "completed" : stop === "cancelled" ? "cancelled" : evaluated === 0 ? "failed" : "partially_completed";
    const code = status === "completed" ? null : stop ?? "cases_not_evaluated";
    await tx.query("UPDATE app.eval_run SET status = $2, outcome_code = $3 WHERE id = $1", [runId, status, code]);
    deps.log("evaluation.run_finished", { status, code: code ?? "ok", evaluated, total });
    return { status, code };
  });
}
