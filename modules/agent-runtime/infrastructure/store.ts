// Runs and steps in the database. The database enforces who may move a run; these are only the statements.
import { createHash } from "node:crypto";
import type { Definition, RunState } from "../domain/run.ts";
import type { Tool } from "../domain/tools.ts";

export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;

/**
 * The definition the run starts under, or null when a run already exists for the task (an earlier worker started it, and it
 * is not started again). Throws 55000 with a short code when the database does not admit it.
 */
export async function createRun(tx: Tx, taskId: string, receiptId: string, requestedBy: string): Promise<Definition | null> {
  // A run a person resumed goes on under the definition it started with. Looked for first: inserting again would be admitted
  // again, and counted twice.
  const resumed = rows<Definition>(await tx.query(
    `SELECT v.tools, v.max_steps AS "maxSteps", v.max_duration_ms AS "durationMs" FROM app.agent_run r
     JOIN ai.agent_version v ON v.agent = r.agent AND v.version = r.agent_version
     WHERE r.task_id = $1 AND r.state = 'received' AND r.resumed`, [taskId]))[0];
  if (resumed) return resumed;
  const made = rows<{ agent: string; version: number }>(await tx.query(
    `INSERT INTO app.agent_run (tenant_id, task_id, receipt_id, requested_by) VALUES (app.current_tenant(), $1, $2, $3)
     ON CONFLICT (tenant_id, task_id) DO NOTHING RETURNING agent, agent_version AS version`, [taskId, receiptId, requestedBy]))[0];
  if (!made) return null;
  return rows<Definition>(await tx.query(
    `SELECT tools, max_steps AS "maxSteps", max_duration_ms AS "durationMs" FROM ai.agent_version WHERE agent = $1 AND version = $2`,
    [made.agent, made.version]))[0]!;
}

export async function moveRun(tx: Tx, taskId: string, from: RunState, to: RunState, reason: string): Promise<boolean> {
  return rows(await tx.query("UPDATE app.agent_run SET state = $3, reason = $4 WHERE task_id = $1 AND state = $2 RETURNING 1",
    [taskId, from, to, reason.slice(0, 40)])).length === 1;
}

export async function cancelRequested(tx: Tx, taskId: string): Promise<boolean> {
  return rows<{ cancel: boolean }>(await tx.query(
    "SELECT cancel_requested AS cancel FROM app.agent_run WHERE task_id = $1", [taskId]))[0]?.cancel !== false; // unknown stops
}

export async function pauseRequested(tx: Tx, taskId: string): Promise<boolean> {
  return rows<{ pause: boolean }>(await tx.query(
    "SELECT pause_requested AS pause FROM app.agent_run WHERE task_id = $1", [taskId]))[0]?.pause === true;
}

/** How many steps earlier passes of this run recorded, so that a resumed run numbers its own after them. */
export async function stepsRecorded(tx: Tx, taskId: string): Promise<number> {
  return rows<{ next: number }>(await tx.query(
    "SELECT coalesce(max(step) + 1, 0)::int AS next FROM app.agent_step WHERE task_id = $1", [taskId]))[0]?.next ?? 0;
}

/** For a signed-in person. The database refuses unless the workspace allows pausing. */
export async function pauseRun(tx: Tx, taskId: string): Promise<void> {
  const done = rows(await tx.query(
    `UPDATE app.agent_run SET pause_requested = true
     WHERE task_id = $1 AND state IN ('received', 'planning', 'executing', 'composing') AND NOT cancel_requested RETURNING 1`, [taskId]));
  if (done.length === 0) throw new Error("no such running agent run");
}

/** The run is queued again. It plans and reads afresh, with what is allowed and published now. */
export async function resumeRun(tx: Tx, taskId: string): Promise<void> {
  const done = rows(await tx.query(
    "UPDATE app.agent_run SET state = 'received', pause_requested = false WHERE task_id = $1 AND state = 'paused' RETURNING 1",
    [taskId]));
  if (done.length === 0) throw new Error("no such paused agent run");
}

export async function blockedTools(tx: Tx): Promise<Set<string>> {
  // The platform's switches and this workspace's own.
  return new Set(rows<{ tool: string }>(await tx.query(
    `SELECT tool FROM ai.tool_block WHERE blocked OR retired UNION SELECT unnest(disabled_tools) FROM app.agent_policy`)).map((r) => r.tool));
}

export async function beginStep(tx: Tx, taskId: string, step: number, tool: Tool, args: Record<string, string>): Promise<boolean> {
  const digest = createHash("sha256").update(JSON.stringify(args)).digest("hex");
  return rows(await tx.query(
    `INSERT INTO app.agent_step (tenant_id, task_id, step, tool, tool_version, args_sha256)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5) ON CONFLICT (tenant_id, task_id, step) DO NOTHING RETURNING 1`,
    [taskId, step, tool.id, tool.version, digest])).length === 1;
}

export async function endStep(tx: Tx, taskId: string, step: number, outcome: string, reason?: string): Promise<void> {
  await tx.query("UPDATE app.agent_step SET outcome = $3, reason = $4 WHERE task_id = $1 AND step = $2 AND outcome IS NULL",
    [taskId, step, outcome, reason ?? null]);
}

/** For a signed-in person. */
export async function listRuns(tx: Tx) {
  await tx.query("SELECT app.require('ai.read')");
  return rows(await tx.query(
    `SELECT r.task_id AS id, r.receipt_id AS "receiptId", r.state, r.reason, r.cancel_requested AS "cancelRequested",
       r.pause_requested AS "pauseRequested", r.created_at AS "createdAt",
       coalesce((SELECT json_agg(json_build_object('tool', s.tool, 'outcome', s.outcome) ORDER BY s.step)
                 FROM app.agent_step s WHERE s.tenant_id = r.tenant_id AND s.task_id = r.task_id), '[]') AS steps
     FROM app.agent_run r ORDER BY r.created_at DESC LIMIT 30`));
}

/** "stopped" when a paused run was ended here and now; "asked" when a worker will stop it. */
export async function cancelRun(tx: Tx, taskId: string): Promise<"asked" | "stopped"> {
  const paused = rows(await tx.query(
    "UPDATE app.agent_run SET state = 'cancelled', cancel_requested = true WHERE task_id = $1 AND state = 'paused' RETURNING 1",
    [taskId]));
  if (paused.length > 0) return "stopped";
  const done = rows(await tx.query(
    `UPDATE app.agent_run SET cancel_requested = true
     WHERE task_id = $1 AND state IN ('received', 'planning', 'executing', 'composing') RETURNING 1`, [taskId]));
  if (done.length === 0) throw new Error("no such running agent run");
  return "asked";
}

/** What a draft drew on. It cannot be approved once any of these is withdrawn or replaced. */
export async function addSources(tx: Tx, taskId: string, versionIds: readonly string[]): Promise<void> {
  await tx.query(
    `INSERT INTO app.agent_run_source (tenant_id, task_id, version_id) SELECT app.current_tenant(), $1, unnest($2::uuid[])
     ON CONFLICT DO NOTHING`, [taskId, versionIds]);
}

export async function listHandoffs(tx: Tx) {
  await tx.query("SELECT app.require('ai.read')");
  return rows(await tx.query(
    `SELECT task_id AS id, receipt_id AS "receiptId", reason, run_state AS "runState", state,
       coalesce(claimed_by = app.current_principal(), false) AS mine, created_at AS "createdAt",
       assigned_to AS "assignedTo", coalesce(assigned_to = app.current_principal(), false) AS "assignedToMe",
       due_at AS "dueAt", coalesce(due_at < now(), false) AS overdue
     FROM app.agent_handoff WHERE state <> 'resolved'
     ORDER BY (run_state = 'requires_review') DESC, due_at NULLS LAST, created_at LIMIT 50`));
}

/** Sets who should work an unresolved handoff and by when; a field left undefined stays, null clears it. */
export async function assignHandoff(tx: Tx, taskId: string, change: { assignedTo?: string | null; dueAt?: string | null }): Promise<void> {
  const done = rows(await tx.query(
    `UPDATE app.agent_handoff SET assigned_to = CASE WHEN $2::boolean THEN $3::uuid ELSE assigned_to END,
       due_at = CASE WHEN $4::boolean THEN $5::timestamptz ELSE due_at END
     WHERE task_id = $1 AND state <> 'resolved' RETURNING 1`,
    [taskId, change.assignedTo !== undefined, change.assignedTo ?? null, change.dueAt !== undefined, change.dueAt ?? null]));
  if (done.length === 0) throw new Error("no such unresolved handoff");
}

export async function claimHandoff(tx: Tx, taskId: string): Promise<void> {
  const done = rows(await tx.query("UPDATE app.agent_handoff SET state = 'claimed' WHERE task_id = $1 AND state = 'open' RETURNING 1", [taskId]));
  if (done.length === 0) throw new Error("no such open handoff");
}

export async function resolveHandoff(tx: Tx, taskId: string, resolution: string): Promise<void> {
  const done = rows(await tx.query(
    "UPDATE app.agent_handoff SET state = 'resolved', resolution = $2 WHERE task_id = $1 AND state = 'claimed' RETURNING 1",
    [taskId, resolution]));
  if (done.length === 0) throw new Error("no such claimed handoff");
}

export interface AgentPolicy {
  enabled: boolean; disabledTools: string[]; maxConcurrent: number; maxRunsPerHour: number;
  handoffDueMinutes?: number | null; // left as it was when not given; null: handoffs get no due time
  pauseAllowed?: boolean;            // likewise; off until a workspace turns it on
}

export async function agentPolicy(tx: Tx): Promise<AgentPolicy> {
  await tx.query("SELECT app.require('ai.read')");
  return rows<AgentPolicy>(await tx.query(
    `SELECT enabled, disabled_tools AS "disabledTools", max_concurrent AS "maxConcurrent", max_runs_per_hour AS "maxRunsPerHour",
       handoff_due_minutes AS "handoffDueMinutes", pause_allowed AS "pauseAllowed" FROM app.agent_policy`))[0]
    ?? { enabled: true, disabledTools: [], maxConcurrent: 2, maxRunsPerHour: 30, handoffDueMinutes: null, pauseAllowed: false };
}

export async function setAgentPolicy(tx: Tx, p: AgentPolicy): Promise<void> {
  await tx.query(
    `INSERT INTO app.agent_policy (tenant_id, enabled, disabled_tools, max_concurrent, max_runs_per_hour)
     VALUES (app.current_tenant(), $1, $2, $3, $4)
     ON CONFLICT (tenant_id) DO UPDATE SET enabled = $1, disabled_tools = $2, max_concurrent = $3, max_runs_per_hour = $4`,
    [p.enabled, p.disabledTools, p.maxConcurrent, p.maxRunsPerHour]);
  if (p.handoffDueMinutes !== undefined) await tx.query("UPDATE app.agent_policy SET handoff_due_minutes = $1", [p.handoffDueMinutes]);
  if (p.pauseAllowed !== undefined) await tx.query("UPDATE app.agent_policy SET pause_allowed = $1", [p.pauseAllowed]);
}

/** What an operator of one workspace needs to see. Read from the records themselves, never kept separately. */
export async function operations(tx: Tx) {
  await tx.query("SELECT app.require('ai.read')");
  const all = async (text: string) => rows(await tx.query(text));
  return {
    byState: await all(`SELECT state, count(*)::int AS runs, round(avg(extract(epoch FROM updated_at - created_at)) * 1000)::int AS "averageMs"
      FROM app.agent_run WHERE created_at > now() - interval '24 hours' GROUP BY state ORDER BY state`),
    reasons: await all(`SELECT state, reason, count(*)::int AS runs FROM app.agent_run
      WHERE created_at > now() - interval '7 days' AND state <> 'completed' GROUP BY state, reason ORDER BY count(*) DESC LIMIT 20`),
    tools: await all(`SELECT tool, coalesce(outcome, 'running') AS outcome, count(*)::int AS calls,
        round(avg(extract(epoch FROM finished_at - started_at)) * 1000)::int AS "averageMs"
      FROM app.agent_step WHERE started_at > now() - interval '7 days' GROUP BY tool, coalesce(outcome, 'running') ORDER BY tool, outcome`),
    stuck: await all(`SELECT task_id AS id, state, created_at AS "createdAt" FROM app.agent_run
      WHERE state IN ('received', 'planning', 'executing', 'composing') AND updated_at < now() - interval '10 minutes' ORDER BY created_at LIMIT 20`),
    handoffs: await all(`SELECT state, count(*)::int AS n, min(created_at) AS oldest FROM app.agent_handoff
      WHERE state <> 'resolved' GROUP BY state ORDER BY state`),
    // Definitions and the platform's switches are shown, not edited here: they belong to the platform operator.
    agents: await all(`SELECT a.agent, a.version, a.state, v.tools, v.max_steps AS "maxSteps", v.max_duration_ms AS "durationMs", a.reason
      FROM ai.agent a JOIN ai.agent_version v USING (agent, version) ORDER BY a.agent`),
    versions: await all(`SELECT agent, version, tools, max_steps AS "maxSteps", max_duration_ms AS "durationMs", reason, created_at AS "createdAt"
      FROM ai.agent_version ORDER BY agent, version DESC LIMIT 50`),
    blocked: await all(`SELECT tool, retired, reason FROM ai.tool_block WHERE blocked ORDER BY tool`),
  };
}

/** One run's own records, in order. */
export async function runTrace(tx: Tx, taskId: string) {
  await tx.query("SELECT app.require('ai.read')");
  const run = rows(await tx.query(
    `SELECT task_id AS id, receipt_id AS "receiptId", requested_by AS "requestedBy", agent, agent_version AS "agentVersion", state, reason,
       cancel_requested AS "cancelRequested", created_at AS "createdAt", updated_at AS "updatedAt" FROM app.agent_run WHERE task_id = $1`,
    [taskId]))[0];
  if (!run) throw new Error("no such agent run");
  const steps = rows(await tx.query(
    `SELECT step, tool, tool_version AS "toolVersion", outcome, reason, started_at AS "startedAt", finished_at AS "finishedAt"
     FROM app.agent_step WHERE task_id = $1 ORDER BY step`, [taskId]));
  const sources = rows(await tx.query("SELECT version_id AS \"versionId\" FROM app.agent_run_source WHERE task_id = $1", [taskId]));
  const handoff = rows(await tx.query(
    `SELECT state, resolution, created_at AS "createdAt", claimed_at AS "claimedAt", resolved_at AS "resolvedAt"
     FROM app.agent_handoff WHERE task_id = $1`, [taskId]))[0] ?? null;
  return { run, steps, sources, handoff };
}
