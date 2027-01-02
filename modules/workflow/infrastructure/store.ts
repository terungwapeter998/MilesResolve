// Definitions and runs. The state machine is held by database triggers; these statements only ask.
import type { Move, RunState, Step } from "../domain/next.ts";

export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;

/** A draft cannot be started until someone other than its author releases it. */
export async function defineWorkflow(tx: Tx, name: string, steps: unknown[], reason: string, draft = false) {
  const { version } = rows<{ version: number }>(await tx.query(
    `INSERT INTO app.workflow_definition (tenant_id, name, version, steps, reason, created_by)
     VALUES (app.current_tenant(), $1, 0, $2, $3, app.current_principal()) RETURNING version`,
    [name, JSON.stringify(steps), reason]))[0]!;
  if (draft) await releaseVersion(tx, name, version, "draft");
  return { version };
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

/** `input` holds the arguments of each action step, keyed by step number from 0. With a start key, asking twice for the
 * same thing gives the same run, and a different request under the same key is refused. */
export async function startWorkflow(tx: Tx, name: string, input: Record<string, unknown>, reason: string,
  options: { startKey?: string; deadlineAt?: string; subjectId?: string } = {}) {
  if (options.startKey) {
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended('workflow_start:' || app.current_tenant()::text || ':' || $1, 0))",
      [options.startKey]);
    const earlier = rows<{ id: string; same: boolean }>(await tx.query(
      `SELECT id, (name = $2 AND payload = $3::jsonb AND subject_id IS NOT DISTINCT FROM $4::uuid) AS same
       FROM app.workflow_run WHERE start_key = $1`,
      [options.startKey, name, JSON.stringify(input), options.subjectId ?? null]))[0];
    if (earlier) {
      await tx.query("SELECT app.require('action.request')");
      if (!earlier.same) throw new Error("no such run: that start key was used for another one");
      return earlier.id;
    }
  }
  return rows<{ id: string }>(await tx.query(
    `INSERT INTO app.workflow_run (tenant_id, name, version, steps, payload, state, started_by, reason, start_key, deadline_at,
       subject_id)
     VALUES (app.current_tenant(), $1, 0, '[]', $2, 'running', app.current_principal(), $3, $4, $5, $6) RETURNING id`,
    [name, JSON.stringify(input), reason, options.startKey ?? null, options.deadlineAt ?? null, options.subjectId ?? null]))[0]!.id;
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

/** Runs the runner might move now. Nothing at all while the platform has workflows switched off. Suspended and set-aside
 * runs are passed over. The limit is the most a workspace may have open, so waiting runs cannot hide newer ones. */
export async function openRuns(tx: Tx) {
  return rows<{ id: string }>(await tx.query(
    `SELECT r.id FROM app.workflow_run r
     LEFT JOIN app.workflow_fault f ON f.tenant_id = r.tenant_id AND f.run_id = r.id
     WHERE r.state NOT IN ('succeeded', 'failed', 'cancelled') AND r.suspended_at IS NULL
       AND (r.state <> 'waiting_time' OR r.resume_at <= now() OR r.deadline_at <= now())
       AND (f.run_id IS NULL OR f.failures = 0 OR (NOT f.quarantined AND f.next_attempt_at <= now()))
       AND EXISTS (SELECT 1 FROM ai.workflow_switch w WHERE w.state = 'ACTIVE')
     ORDER BY r.created_at LIMIT 1000`)).map((r) => r.id);
}

export interface LockedRun { id: string; state: RunState; step: number; steps: Step[]; input: Record<string, Record<string, unknown>> | null; reason: string; due: boolean; overdue: boolean }

/** Holds the run until the transaction ends, so two runners cannot move it at once and a crash leaves it unmoved. */
export async function lockRun(tx: Tx, runId: string) {
  return rows<LockedRun>(await tx.query(
    `SELECT id, state, current_step AS "step", steps, payload AS input, reason, coalesce(resume_at <= now(), false) AS due,
       coalesce(deadline_at <= now(), false) AS overdue
     FROM app.workflow_run WHERE id = $1 AND suspended_at IS NULL AND state NOT IN ('succeeded', 'failed', 'cancelled')
     FOR UPDATE SKIP LOCKED`, [runId]))[0] ?? null;
}

/** What the steps that wait on records have received. The decision is Phase 15's and is only read. */
export async function waitFacts(tx: Tx, run: LockedRun) {
  const step = run.steps[run.step];
  if (run.state === "waiting_event" && step?.kind === "event") {
    const found = rows(await tx.query(
      `SELECT 1 FROM app.event e JOIN app.workflow_run r ON r.tenant_id = e.tenant_id AND r.id = $1
       WHERE e.type = $2 AND e.aggregate_id = r.subject_id AND e.recorded_at >= r.created_at AND e.id <> ALL (r.consumed_events)
       LIMIT 1`, [run.id, step.eventType]));
    return { happened: found.length > 0 };
  }
  if (run.state === "waiting_parallel" && step?.kind === "parallel") {
    const tasks = rows<{ declined: number; open: number }>(await tx.query(
      `SELECT count(*) FILTER (WHERE outcome = 'declined')::int AS declined,
         count(*) FILTER (WHERE outcome IS DISTINCT FROM 'done')::int AS open
       FROM app.workflow_task WHERE run_id = $1 AND step = $2`, [run.id, run.step]))[0]!;
    const signals = step.signals ?? [];
    const got = rows<{ n: number }>(await tx.query(
      "SELECT count(DISTINCT name)::int AS n FROM app.workflow_signal WHERE run_id = $1 AND name = ANY ($2) AND consumed_step IS NULL",
      [run.id, signals]))[0]!.n;
    return { parallel: { declined: tasks.declined > 0, complete: tasks.open === 0 && got === signals.length } };
  }
  if ((run.state === "waiting_decision" && step?.kind === "decision") || (run.state === "waiting_branch" && step?.kind === "branch")) {
    const found = rows<{ outcome: string }>(await tx.query(
      // the same rule as the database guard: a type asked a second time is answered only by a decision made since
      `SELECT x.outcome FROM app.decision_record x JOIN app.workflow_run r ON r.id = $1::uuid
       WHERE x.subject_type = 'workflow_run' AND x.subject_id = $1 AND x.decision_type = $2
         AND (NOT EXISTS (SELECT 1 FROM jsonb_array_elements(r.steps) WITH ORDINALITY e
                          WHERE e.ordinality - 1 < r.current_step AND e.value ->> 'decisionType' = $2)
              OR x.evaluated_at > (SELECT max(h.at) FROM app.workflow_history h
                                   WHERE h.run_id = r.id AND h.step = r.current_step AND h.state = r.state))
       ORDER BY x.evaluated_at DESC LIMIT 1`, [run.id, step.decisionType]))[0];
    return { decisionOutcome: found?.outcome ?? null };
  }
  if (run.state === "waiting_signal" && step?.kind === "signal") {
    const found = rows(await tx.query(
      "SELECT 1 FROM app.workflow_signal WHERE run_id = $1 AND name = $2 AND consumed_step IS NULL LIMIT 1", [run.id, step.signal]));
    return { signalled: found.length > 0 };
  }
  if (run.state === "waiting_task") {
    const found = rows<{ outcome: "done" | "declined" }>(await tx.query(
      "SELECT outcome FROM app.workflow_task WHERE run_id = $1 AND step = $2 AND state = 'completed'", [run.id, run.step]))[0];
    return { taskOutcome: found?.outcome ?? null };
  }
  return {};
}

/** Recorded in its own transaction after a move failed: the database counts, delays and finally sets the run aside. */
export async function recordFault(tx: Tx, runId: string, code: string) {
  await tx.query(
    `INSERT INTO app.workflow_fault (tenant_id, run_id, failures, code, next_attempt_at, quarantined)
     VALUES (app.current_tenant(), $1, 0, $2, now(), false)
     ON CONFLICT (tenant_id, run_id) DO UPDATE SET code = EXCLUDED.code`, [runId, code.slice(0, 40)]);
}

export async function retryRun(tx: Tx, runId: string) {
  const done = await tx.query("UPDATE app.workflow_fault SET failures = 0 WHERE run_id = $1 RETURNING run_id", [runId]);
  if (rows(done).length === 0) throw new Error("no such run that failed to move");
}

export async function sendSignal(tx: Tx, runId: string, name: string, key: string, note: string | null) {
  const added = rows(await tx.query(
    `INSERT INTO app.workflow_signal (tenant_id, run_id, name, idempotency_key, note, sent_by)
     VALUES (app.current_tenant(), $1, $2, $3, $4, app.current_principal())
     ON CONFLICT (tenant_id, run_id, idempotency_key) DO NOTHING RETURNING id`, [runId, name, key, note]));
  if (added.length > 0) return { received: true };
  const earlier = rows<{ name: string }>(await tx.query(
    "SELECT name FROM app.workflow_signal WHERE run_id = $1 AND idempotency_key = $2", [runId, key]))[0];
  if (earlier?.name !== name) throw new Error("no such signal: that key was used for another one");
  return { received: false }; // already had it
}

export async function claimTask(tx: Tx, id: string) {
  await changed(tx, "UPDATE app.workflow_task SET state = 'claimed' WHERE id = $1 RETURNING id", [id]);
}
export async function releaseTask(tx: Tx, id: string) {
  await changed(tx, "UPDATE app.workflow_task SET state = 'open' WHERE id = $1 RETURNING id", [id]);
}
// an update that the caller's rights or a wrong id reduce to nothing must not be reported as done
async function changed(tx: Tx, sql: string, values: unknown[]) {
  const done = (await tx.query(sql, values)) as { rows: unknown[] };
  if (done.rows.length === 0) throw new Error("no such task");
}
export async function completeTask(tx: Tx, id: string, outcome: "done" | "declined", note: string) {
  await changed(tx, "UPDATE app.workflow_task SET state = 'completed', outcome = $2, note = $3 WHERE id = $1 RETURNING id", [id, outcome, note]);
}

export async function suspendRun(tx: Tx, runId: string, suspend: boolean) {
  const done = await tx.query(
    `UPDATE app.workflow_run SET suspended_at = ${suspend ? "now()" : "NULL"}
     WHERE id = $1 AND (suspended_at IS NULL) = $2 AND state NOT IN ('succeeded', 'failed', 'cancelled') RETURNING id`,
    [runId, suspend]);
  if (rows(done).length === 0) throw new Error("no such run that can be changed that way");
}

export async function terminateRun(tx: Tx, runId: string) {
  const done = await tx.query(
    `UPDATE app.workflow_run SET state = 'failed', outcome_code = 'terminated'
     WHERE id = $1 AND state NOT IN ('succeeded', 'failed', 'cancelled') RETURNING id`, [runId]);
  if (rows(done).length === 0) throw new Error("no such run that can still be terminated");
}

/** Starts the run that undoes what a failed or cancelled one did. Its actions are approved and sent like any others. */
export async function compensateRun(tx: Tx, runId: string, input: Record<string, unknown>, reason: string) {
  return rows<{ id: string }>(await tx.query(
    `INSERT INTO app.workflow_run (tenant_id, name, version, steps, payload, state, started_by, reason, compensates)
     VALUES (app.current_tenant(), '', 0, '[]', $2, 'running', app.current_principal(), $3, $1) RETURNING id`,
    [runId, JSON.stringify(input), reason]))[0]!.id;
}

export async function releaseVersion(tx: Tx, name: string, version: number, state: "draft" | "active" | "retired") {
  await tx.query(
    `INSERT INTO app.workflow_version_state (tenant_id, name, version, state, changed_by)
     VALUES (app.current_tenant(), $1, $2, $3, app.current_principal())
     ON CONFLICT (tenant_id, name, version) DO UPDATE SET state = EXCLUDED.state`, [name, version, state]);
}

/** No new run of this name can start; runs already started keep their own steps (Phase 23 suspension). */
export async function retireWorkflow(tx: Tx, name: string): Promise<number> {
  return rows(await tx.query(
    `INSERT INTO app.workflow_version_state (tenant_id, name, version, state, changed_by)
     SELECT d.tenant_id, d.name, d.version, 'retired', app.current_principal() FROM app.workflow_definition d WHERE d.name = $1
     ON CONFLICT (tenant_id, name, version) DO UPDATE SET state = 'retired' WHERE app.workflow_version_state.state <> 'retired'
     RETURNING version`, [name])).length;
}

/** What needs a person: open tasks, runs set aside or suspended, and runs that wait for something. */
export async function workflowWork(tx: Tx) {
  await tx.query("SELECT app.require('action.read')");
  return {
    tasks: rows(await tx.query(
      `SELECT id, run_id AS "runId", step, title, state, claimed_by AS "claimedBy", due_at AS "dueAt" FROM app.workflow_task
       WHERE state IN ('open', 'claimed') ORDER BY due_at LIMIT 100`)),
    runs: rows(await tx.query(
      `SELECT r.id, r.name, r.version, r.state, r.current_step AS "step", r.steps, r.outcome_code AS "outcomeCode",
         r.suspended_at AS "suspendedAt", r.deadline_at AS "deadlineAt", r.compensates, coalesce(f.failures, 0) AS failures,
         coalesce(f.quarantined, false) AS quarantined, f.code AS "faultCode",
         (SELECT c.state FROM app.workflow_run c WHERE c.compensates = r.id ORDER BY c.created_at DESC LIMIT 1) AS "undo"
       FROM app.workflow_run r LEFT JOIN app.workflow_fault f ON f.tenant_id = r.tenant_id AND f.run_id = r.id
       ORDER BY r.created_at DESC LIMIT 100`)),
    versions: rows(await tx.query(
      `SELECT d.name, d.version, coalesce(v.state, 'active') AS state FROM app.workflow_definition d
       LEFT JOIN app.workflow_version_state v ON v.tenant_id = d.tenant_id AND v.name = d.name AND v.version = d.version
       ORDER BY d.name, d.version DESC LIMIT 200`)),
  };
}

/** Counts across workspaces for monitoring, read with the maintenance login. */
export async function workflowStats(maintenance: Tx) {
  return rows<{ metric: string; label: string; n: number }>(await maintenance.query(
    `SELECT 'open' AS metric, state AS label, count(*)::int AS n FROM app.workflow_run
       WHERE state NOT IN ('succeeded', 'failed', 'cancelled') AND suspended_at IS NULL GROUP BY state
     UNION ALL SELECT 'suspended', '', count(*)::int FROM app.workflow_run
       WHERE suspended_at IS NOT NULL AND state NOT IN ('succeeded', 'failed', 'cancelled')
     UNION ALL SELECT 'quarantined', '', count(*)::int FROM app.workflow_fault WHERE quarantined
     UNION ALL SELECT 'overdue_tasks', '', count(*)::int FROM app.workflow_task WHERE state IN ('open', 'claimed') AND due_at <= now()`));
}

export async function applyMove(tx: Tx, run: LockedRun, move: Move) {
  await tx.query("UPDATE app.workflow_run SET state = $2, current_step = $3, outcome_code = $4 WHERE id = $1",
    [run.id, move.to, move.goto ?? run.step + (move.advance ? 1 : 0), move.code]);
}

/** Moves a suspended run to a newer active version. The database refuses one that changes what the run has reached. */
export async function moveRun(tx: Tx, runId: string, version: number) {
  const done = await tx.query(
    "UPDATE app.workflow_run SET version = $2 WHERE id = $1 AND version < $2 RETURNING id", [runId, version]);
  if (rows(done).length === 0) throw new Error("no such run on an earlier version");
}
