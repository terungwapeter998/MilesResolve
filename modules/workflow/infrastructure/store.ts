// Definitions and runs. The state machine is held by database triggers; these statements only ask.
import type { Move, RunState, Step } from "../domain/next.ts";

export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;

export async function defineWorkflow(tx: Tx, name: string, steps: unknown[], reason: string) {
  await tx.query(
    `INSERT INTO app.workflow_definition (tenant_id, name, version, steps, reason, created_by)
     VALUES (app.current_tenant(), $1, 0, $2, $3, app.current_principal())`, [name, JSON.stringify(steps), reason]);
}

export async function listWorkflows(tx: Tx) {
  await tx.query("SELECT app.require('action.read')");
  return {
    platform: rows(await tx.query("SELECT state FROM ai.workflow_switch"))[0] ?? null,
    definitions: rows(await tx.query(
      `SELECT DISTINCT ON (name) name, version, steps, reason FROM app.workflow_definition ORDER BY name, version DESC`)),
    runs: rows(await tx.query(
      `SELECT id, name, version, steps, payload AS input, state, current_step AS "step", resume_at AS "resumeAt",
         outcome_code AS "outcomeCode", started_by AS "startedBy", reason, created_at AS "createdAt", finished_at AS "finishedAt"
       FROM app.workflow_run ORDER BY created_at DESC LIMIT 100`)),
  };
}

export async function workflowHistory(tx: Tx, runId: string) {
  await tx.query("SELECT app.require('action.read')");
  return rows(await tx.query("SELECT step, state, code, at FROM app.workflow_history WHERE run_id = $1 ORDER BY seq", [runId]));
}

/** `input` holds the arguments of each action step, keyed by step number from 0. */
export async function startWorkflow(tx: Tx, name: string, input: Record<string, unknown>, reason: string) {
  return rows<{ id: string }>(await tx.query(
    `INSERT INTO app.workflow_run (tenant_id, name, version, steps, payload, state, started_by, reason)
     VALUES (app.current_tenant(), $1, 0, '[]', $2, 'running', app.current_principal(), $3) RETURNING id`,
    [name, JSON.stringify(input), reason]))[0]!.id;
}

export async function cancelWorkflow(tx: Tx, runId: string) {
  const done = await tx.query(
    "UPDATE app.workflow_run SET state = 'cancelled' WHERE id = $1 AND state NOT IN ('succeeded', 'failed', 'cancelled') RETURNING id", [runId]);
  if (rows(done).length === 0) throw new Error("no such run that can still be cancelled");
}

export async function eraseWorkflowArguments(tx: Tx, runId: string) {
  const done = await tx.query("UPDATE app.workflow_run SET payload = NULL WHERE id = $1 AND payload IS NOT NULL RETURNING id", [runId]);
  if (rows(done).length === 0) throw new Error("no such run with arguments to erase");
}

/** Runs the runner might move now. Nothing at all while the platform has workflows switched off. */
export async function openRuns(tx: Tx) {
  return rows<{ id: string }>(await tx.query(
    `SELECT r.id FROM app.workflow_run r WHERE r.state NOT IN ('succeeded', 'failed', 'cancelled')
       AND (r.state <> 'waiting_time' OR r.resume_at <= now())
       AND EXISTS (SELECT 1 FROM ai.workflow_switch w WHERE w.state = 'ACTIVE')
     ORDER BY r.created_at LIMIT 200`)).map((r) => r.id);
}

export interface LockedRun { id: string; state: RunState; step: number; steps: Step[]; input: Record<string, Record<string, unknown>> | null; reason: string; due: boolean }

/** Holds the run until the transaction ends, so two runners cannot move it at once and a crash leaves it unmoved. */
export async function lockRun(tx: Tx, runId: string) {
  return rows<LockedRun>(await tx.query(
    `SELECT id, state, current_step AS "step", steps, payload AS input, reason, coalesce(resume_at <= now(), false) AS due
     FROM app.workflow_run WHERE id = $1 AND state NOT IN ('succeeded', 'failed', 'cancelled') FOR UPDATE SKIP LOCKED`, [runId]))[0] ?? null;
}

export async function applyMove(tx: Tx, run: LockedRun, move: Move) {
  await tx.query("UPDATE app.workflow_run SET state = $2, current_step = $3, outcome_code = $4 WHERE id = $1",
    [run.id, move.to, run.step + (move.advance ? 1 : 0), move.code]);
}
