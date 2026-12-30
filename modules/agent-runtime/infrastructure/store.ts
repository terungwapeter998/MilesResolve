// Runs and steps in the database. The database enforces who may move a run; these are only the statements.
import { createHash } from "node:crypto";
import type { RunState } from "../domain/run.ts";
import type { Tool } from "../domain/tools.ts";

export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;

/** False when a run already exists for the task: an earlier worker started it and it is not started again. */
export async function createRun(tx: Tx, taskId: string, receiptId: string, requestedBy: string): Promise<boolean> {
  return rows(await tx.query(
    `INSERT INTO app.agent_run (tenant_id, task_id, receipt_id, requested_by) VALUES (app.current_tenant(), $1, $2, $3)
     ON CONFLICT (tenant_id, task_id) DO NOTHING RETURNING 1`, [taskId, receiptId, requestedBy])).length === 1;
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
  return new Set(rows<{ tool: string }>(await tx.query("SELECT tool FROM ai.tool_block WHERE blocked")).map((r) => r.tool));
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
