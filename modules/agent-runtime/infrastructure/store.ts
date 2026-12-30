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
       r.created_at AS "createdAt",
       coalesce((SELECT json_agg(json_build_object('tool', s.tool, 'outcome', s.outcome) ORDER BY s.step)
                 FROM app.agent_step s WHERE s.tenant_id = r.tenant_id AND s.task_id = r.task_id), '[]') AS steps
     FROM app.agent_run r ORDER BY r.created_at DESC LIMIT 30`));
}

export async function cancelRun(tx: Tx, taskId: string): Promise<void> {
  const done = rows(await tx.query(
    `UPDATE app.agent_run SET cancel_requested = true
     WHERE task_id = $1 AND state IN ('received', 'planning', 'executing', 'composing') RETURNING 1`, [taskId]));
  if (done.length === 0) throw new Error("no such running agent run");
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
       coalesce(claimed_by = app.current_principal(), false) AS mine, created_at AS "createdAt"
     FROM app.agent_handoff WHERE state <> 'resolved' ORDER BY (run_state = 'requires_review') DESC, created_at LIMIT 50`));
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

export interface AgentPolicy { enabled: boolean; disabledTools: string[]; maxConcurrent: number; maxRunsPerHour: number }

export async function agentPolicy(tx: Tx): Promise<AgentPolicy> {
  await tx.query("SELECT app.require('ai.read')");
  return rows<AgentPolicy>(await tx.query(
    `SELECT enabled, disabled_tools AS "disabledTools", max_concurrent AS "maxConcurrent", max_runs_per_hour AS "maxRunsPerHour"
     FROM app.agent_policy`))[0] ?? { enabled: true, disabledTools: [], maxConcurrent: 2, maxRunsPerHour: 30 };
}

export async function setAgentPolicy(tx: Tx, p: AgentPolicy): Promise<void> {
  await tx.query(
    `INSERT INTO app.agent_policy (tenant_id, enabled, disabled_tools, max_concurrent, max_runs_per_hour)
     VALUES (app.current_tenant(), $1, $2, $3, $4)
     ON CONFLICT (tenant_id) DO UPDATE SET enabled = $1, disabled_tools = $2, max_concurrent = $3, max_runs_per_hour = $4`,
    [p.enabled, p.disabledTools, p.maxConcurrent, p.maxRunsPerHour]);
}
