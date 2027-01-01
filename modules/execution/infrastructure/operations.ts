// Further actions and suggestions. Every rule is a database trigger; these statements only ask.
import type { Tx } from "./store.ts";
import type { Verdict } from "../domain/outcome.ts";
const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;

export interface NewOperation {
  operation: string; args: Record<string, unknown>; reason: string;
  suggestionId?: string; workflow?: { runId: string; step: number };
  requestKey?: string; // asking twice with one key gives one action
}

/** The database decides whether it is denied or waits for approval, and who the requester is. */
export async function requestOperation(tx: Tx, n: NewOperation) {
  if (n.requestKey) {
    await tx.query(
      "SELECT pg_advisory_xact_lock(hashtextextended('operation_key:' || app.current_tenant()::text || ':' || app.current_principal()::text || ':' || $1, 0))",
      [n.requestKey]);
    const earlier = rows<{ id: string; state: string; refusals: string[]; same: boolean }>(await tx.query(
      `SELECT id, state, refusals, (operation = $2 AND payload = $3::jsonb) IS TRUE AS same FROM app.operation
       WHERE requested_by = app.current_principal() AND request_key = $1`, [n.requestKey, n.operation, JSON.stringify(n.args)]))[0];
    if (earlier) {
      await tx.query("SELECT app.require('action.request')");
      if (!earlier.same) throw new Error("no such action: that request key was used for another one");
      return { id: earlier.id, state: earlier.state, refusals: earlier.refusals };
    }
  }
  return rows<{ id: string; state: string; refusals: string[] }>(await tx.query(
    `INSERT INTO app.operation (tenant_id, operation, payload, payload_sha256, endpoint_sha256, state, requested_by, request_reason,
       suggestion_id, workflow_run_id, workflow_step, expires_at, request_key)
     VALUES (app.current_tenant(), $1, $2, '', '', 'denied', app.current_principal(), $3, $4, $5, $6, now(), $7)
     RETURNING id, state, refusals`,
    [n.operation, JSON.stringify(n.args), n.reason, n.suggestionId ?? null, n.workflow?.runId ?? null, n.workflow?.step ?? null,
      n.requestKey ?? null]))[0]!;
}

/** Before sending, this stops it. While retrying, it stops the retries and leaves the outcome unknown. */
export async function cancelOperation(tx: Tx, id: string) {
  const done = await tx.query(
    `UPDATE app.operation SET state = CASE WHEN state = 'retrying' THEN 'unknown' ELSE 'cancelled' END
     WHERE id = $1 AND state IN ('awaiting_approval', 'approved', 'retrying') RETURNING id`, [id]);
  if (rows(done).length === 0) throw new Error("no such action that can still be cancelled");
}

export async function listOperations(tx: Tx) {
  await tx.query("SELECT app.require('action.read')");
  return rows(await tx.query(
    `SELECT o.id, o.operation, o.payload AS args, o.payload_sha256 AS "payloadSha256", o.state, o.refusals, o.requested_by AS "requestedBy",
       o.request_reason AS "requestReason", o.approvals_required AS "approvalsRequired", o.attempts, o.outcome_code AS "outcomeCode",
       o.reconciliation, o.evidence_level AS "evidence", o.expires_at AS "expiresAt", o.created_at AS "createdAt", o.finished_at AS "finishedAt",
       o.workflow_run_id AS "workflowRunId", e.url
     FROM app.operation o
     LEFT JOIN app.operation_endpoint e ON e.tenant_id = o.tenant_id AND e.operation = o.operation
     ORDER BY o.created_at DESC LIMIT 100`));
}

export async function operationHistory(tx: Tx, id: string) {
  await tx.query("SELECT app.require('action.read')");
  return {
    attempts: rows(await tx.query(
      `SELECT attempt, started_at AS "startedAt", finished_at AS "finishedAt", state, outcome_code AS "outcomeCode",
         provider_status AS "providerStatus" FROM app.operation_attempt WHERE operation_id = $1 ORDER BY attempt`, [id])),
    verifications: rows(await tx.query(
      `SELECT verdict, evidence, verified_by AS "verifiedBy", created_at AS "createdAt"
       FROM app.operation_verification WHERE operation_id = $1 ORDER BY seq`, [id])),
  };
}

export interface ClaimedOperation {
  id: string; operation: string; args: Record<string, unknown>; url: string; secretRef: string; adapter: string; attempt: number;
}

/** Takes one due action, if it still qualifies. Commit this before sending. */
export async function claimOperation(tx: Tx): Promise<ClaimedOperation | "refused" | null> {
  const next = rows<{ id: string }>(await tx.query(
    // One still waiting for its authorization grant (Phase 16) is passed over, so that it does not hold up the others.
    `SELECT id FROM app.operation WHERE (state = 'approved' OR (state = 'retrying' AND next_attempt_at <= now()))
       AND app.authz_action_ready(tenant_id, id) AND NOT app.workflow_action_held(tenant_id, id)
       AND NOT app.fallback_held(tenant_id, id) -- Phase 24: a second reply waits until the first has definitely failed
       -- a destination that keeps failing is left alone for a while; its actions wait
       AND NOT EXISTS (SELECT 1 FROM app.operation_health h WHERE h.tenant_id = app.operation.tenant_id
                       AND h.operation = app.operation.operation AND h.open_until > now())
     ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED`))[0];
  if (!next) return null;
  const after = rows<{ state: string }>(await tx.query("UPDATE app.operation SET state = 'executing' WHERE id = $1 RETURNING state", [next.id]))[0];
  if (after?.state !== "executing") return "refused";
  return rows<ClaimedOperation>(await tx.query(
    `SELECT o.id, o.operation, o.payload AS args, e.url, e.secret_ref AS "secretRef", e.adapter, o.attempts AS attempt
     FROM app.operation o
     JOIN app.operation_endpoint e ON e.tenant_id = o.tenant_id AND e.operation = o.operation
     WHERE o.id = $1`, [next.id]))[0]!;
}

/** The database turns this into "retrying" when, and only when, the endpoint is idempotent and attempts remain. */
export async function finishOperation(tx: Tx, id: string, v: Verdict, attempt: number) {
  // Fenced by the attempt: a worker that was overtaken cannot record its answer over a later send.
  await tx.query(
    "UPDATE app.operation SET state = $2, outcome_code = $3, provider_status = $4 WHERE id = $1 AND state = 'executing' AND attempts = $5",
    [id, v.state, v.code, v.status, attempt]);
}

/** A send whose worker stopped is unknown (or retried, if the endpoint is idempotent). Lapsed requests expire. */
export async function sweepOperations(tx: Tx) {
  await tx.query(
    "UPDATE app.operation SET state = 'unknown', outcome_code = 'worker_stopped' WHERE state = 'executing' AND claimed_at < now() - interval '10 minutes'");
  await tx.query(
    "UPDATE app.operation SET state = 'expired' WHERE state IN ('awaiting_approval', 'approved') AND expires_at <= now()");
}

export async function reconcileOperation(tx: Tx, id: string, happened: boolean, how: string) {
  const done = await tx.query("UPDATE app.operation SET state = $2, reconciliation = $3 WHERE id = $1 AND state = 'unknown' RETURNING id",
    [id, happened ? "succeeded" : "failed", how]);
  if (rows(done).length === 0) throw new Error("no such action with an unknown outcome");
}

/** What a person found when they checked the receiving system. Kept beside the outcome; it changes nothing. */
export async function verifyOperation(tx: Tx, id: string, confirmed: boolean, evidence: string) {
  await tx.query(
    `INSERT INTO app.operation_verification (tenant_id, operation_id, verdict, evidence, verified_by)
     VALUES (app.current_tenant(), $1, $2, $3, app.current_principal())`,
    [id, confirmed ? "confirmed" : "not_confirmed", evidence]);
}

export async function eraseOperationArguments(tx: Tx, id: string) {
  const done = await tx.query("UPDATE app.operation SET payload = NULL WHERE id = $1 AND payload IS NOT NULL RETURNING id", [id]);
  if (rows(done).length === 0) throw new Error("no such action with arguments to erase");
}

/** For the workflow runner: the state of a step's action, or null when none has been asked for. */
export async function operationForStep(tx: Tx, runId: string, step: number): Promise<string | null> {
  return rows<{ state: string }>(await tx.query(
    "SELECT state FROM app.operation WHERE workflow_run_id = $1 AND workflow_step = $2", [runId, step]))[0]?.state ?? null;
}

// ---- suggestions: the only thing an agent may produce about actions. A person turns one into a request, or dismisses it. ----
export async function suggestOperation(tx: Tx, s: {
  operation: string; args: Record<string, unknown>; note?: string; receiptId?: string; taskId?: string }) {
  return rows<{ id: string }>(await tx.query(
    `INSERT INTO app.operation_suggestion (tenant_id, operation, payload, note, receipt_id, task_id)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5) RETURNING id`,
    [s.operation, JSON.stringify(s.args), s.note ?? null, s.receiptId ?? null, s.taskId ?? null]))[0]!.id;
}

export async function listSuggestions(tx: Tx) {
  await tx.query("SELECT app.require('action.read')");
  return rows(await tx.query(
    `SELECT id, operation, payload AS args, note, receipt_id AS "receiptId", created_at AS "createdAt"
     FROM app.operation_suggestion WHERE state = 'open' AND payload IS NOT NULL ORDER BY created_at DESC LIMIT 50`));
}

/** The person asking becomes the requester, so someone else must approve. */
export async function requestFromSuggestion(tx: Tx, suggestionId: string, reason: string) {
  const s = rows<{ operation: string; args: Record<string, unknown> }>(await tx.query(
    "SELECT operation, payload AS args FROM app.operation_suggestion WHERE id = $1 AND state = 'open' AND payload IS NOT NULL", [suggestionId]))[0];
  if (!s) throw new Error("no such open suggestion");
  return requestOperation(tx, { operation: s.operation, args: s.args, reason, suggestionId });
}

export async function dismissSuggestion(tx: Tx, suggestionId: string) {
  const done = await tx.query("UPDATE app.operation_suggestion SET state = 'dismissed' WHERE id = $1 AND state = 'open' RETURNING id", [suggestionId]);
  if (rows(done).length === 0) throw new Error("no such open suggestion");
}
