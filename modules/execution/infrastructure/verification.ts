// Checking what became of actions. The database holds the rules: an outcome moves only with a record of what was said.
import { judge, MAX_CHECKS, nextCheckSeconds, type Checked, type Reported } from "../domain/verification.ts";
import type { Tx } from "./store.ts";
const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;

async function record(tx: Tx, id: string, source: "lookup" | "callback", result: Reported | "contradiction", reference: string | null) {
  await tx.query(
    `INSERT INTO app.operation_evidence (tenant_id, operation_id, source, result, reference)
     VALUES (app.current_tenant(), $1, $2, $3, $4)`, [id, source, result, reference]);
}

/** Records what was said, then applies what it is allowed to change. Returns the new state, or null when nothing moved. */
export async function applyReport(tx: Tx, id: string, source: "lookup" | "callback", result: Reported, reference: string | null) {
  const current = rows<{ state: string; contradicted: boolean }>(await tx.query(
    "SELECT state, contradicted FROM app.operation WHERE id = $1 FOR UPDATE", [id]))[0];
  if (!current || !["accepted", "unknown", "succeeded", "failed"].includes(current.state)) return null;
  await record(tx, id, source, result, reference);
  const judged = judge(current.state as Checked, result);
  if (judged.contradiction && !current.contradicted) {
    await record(tx, id, source, "contradiction", reference);
    await tx.query("UPDATE app.operation SET contradicted = true WHERE id = $1", [id]);
  }
  if (judged.to === null) return null;
  await tx.query("UPDATE app.operation SET state = $2, outcome_code = $3 WHERE id = $1", [id, judged.to, `verified_by_${source}`]);
  return judged.to;
}

/** Applies callbacks that have arrived. One that names an action of another type, or none, is set aside as dealt with. */
export async function applyCallbacks(tx: Tx): Promise<number> {
  const waiting = rows<{ operation: string; messageId: string; id: string; result: Reported; reference: string | null; state: string | null }>(
    await tx.query(
      `SELECT c.operation, c.message_id AS "messageId", c.operation_id AS id, c.result, c.reference, o.state
       FROM app.operation_callback c
       LEFT JOIN app.operation o ON o.tenant_id = c.tenant_id AND o.id = c.operation_id AND o.operation = c.operation
       WHERE c.applied_at IS NULL
         -- one that overtook its send waits until the send is recorded
         AND (o.state IS NULL OR o.state NOT IN ('executing', 'retrying'))
       ORDER BY c.received_at LIMIT 50 FOR UPDATE OF c SKIP LOCKED`));
  for (const c of waiting) {
    if (c.state !== null) await applyReport(tx, c.id, "callback", c.result, c.reference);
    await tx.query("UPDATE app.operation_callback SET applied_at = now() WHERE operation = $1 AND message_id = $2", [c.operation, c.messageId]);
  }
  return waiting.length;
}

/** Whoever was not heard from in time is unknown, for a person to settle. Never failed. */
export async function expireVerification(tx: Tx) {
  await tx.query(
    `UPDATE app.operation SET state = 'unknown', outcome_code = 'verification_expired', verify_after = NULL
     WHERE state = 'accepted' AND (verify_deadline <= now() OR verify_attempts >= $1)`, [MAX_CHECKS]);
}

export interface DueCheck { id: string; operation: string; statusUrl: string; secretRef: string; adapter: string; attempt: number }

/** Takes one due lookup and pushes its next time out before the call, so that a stopped worker does not lose or repeat it. */
export async function claimCheck(tx: Tx): Promise<DueCheck | null> {
  const due = rows<DueCheck>(await tx.query(
    `SELECT o.id, o.operation, e.status_url AS "statusUrl", e.secret_ref AS "secretRef", e.adapter, o.verify_attempts + 1 AS attempt
     FROM app.operation o
     JOIN app.operation_endpoint e ON e.tenant_id = o.tenant_id AND e.operation = o.operation
     WHERE o.state IN ('accepted', 'unknown') AND o.verify_after <= now() AND o.verify_deadline > now() AND o.verify_attempts < $1
       AND e.verify IN ('lookup', 'lookup_or_callback')
     ORDER BY o.verify_after LIMIT 1 FOR UPDATE OF o SKIP LOCKED`, [MAX_CHECKS]))[0];
  if (!due) return null;
  await tx.query(
    "UPDATE app.operation SET verify_attempts = $2, verify_after = now() + make_interval(secs => $3) WHERE id = $1",
    [due.id, due.attempt, nextCheckSeconds(due.attempt)]);
  return due;
}

/** A person asks for another look now. The database sets the time and requires the permission. */
export async function checkAgain(tx: Tx, id: string) {
  const done = await tx.query(
    "UPDATE app.operation SET verify_after = now() WHERE id = $1 AND state = 'accepted' AND verify_deadline > now() RETURNING id", [id]);
  if (rows(done).length === 0) throw new Error("no such action that is still being checked");
}

/** A person stops the checking. The outcome becomes unknown and is settled by reconciliation. */
export async function stopChecking(tx: Tx, id: string) {
  const done = await tx.query("UPDATE app.operation SET state = 'unknown' WHERE id = $1 AND state = 'accepted' RETURNING id", [id]);
  if (rows(done).length === 0) throw new Error("no such action that is still being checked");
}

export async function resetBreaker(tx: Tx, operation: string) {
  const done = await tx.query("UPDATE app.operation_health SET failures = 0 WHERE operation = $1 RETURNING operation", [operation]);
  if (rows(done).length === 0) throw new Error("no such destination with failures");
}

export async function executionWork(tx: Tx) {
  await tx.query("SELECT app.require('action.read')");
  return {
    open: rows(await tx.query(
      `SELECT id, operation, state, outcome_code AS "outcomeCode", evidence_level AS "evidence", contradicted,
         acknowledged_at AS "acknowledgedAt", verify_attempts AS "checks", verify_deadline AS "checkUntil"
       FROM app.operation WHERE state IN ('accepted', 'unknown', 'retrying') OR contradicted ORDER BY created_at DESC LIMIT 100`)),
    destinations: rows(await tx.query(
      `SELECT operation, failures, open_until AS "pausedUntil" FROM app.operation_health WHERE failures > 0 ORDER BY operation`)),
    adapters: rows(await tx.query(
      `SELECT name, version, status_lookup AS "lookup", callback, verified_against AS "verifiedAgainst", limitations
       FROM ai.execution_adapter ORDER BY name`)),
  };
}

/** What was recorded about one action, for a person or for the Phase 19 ledger. No arguments and no provider text. */
export async function executionEvidence(tx: Tx, id: string) {
  await tx.query("SELECT app.require('action.read')");
  return rows(await tx.query(
    "SELECT seq, source, result, reference, at FROM app.operation_evidence WHERE operation_id = $1 ORDER BY seq", [id]));
}

/** Counts across workspaces for monitoring, read with the maintenance login. */
export async function executionStats(maintenance: Tx) {
  return rows<{ metric: string; label: string; n: number }>(await maintenance.query(
    `SELECT 'open' AS metric, state AS label, count(*)::int AS n FROM app.operation
       WHERE state IN ('approved', 'executing', 'retrying', 'accepted', 'unknown') GROUP BY state
     UNION ALL SELECT 'contradicted', '', count(*)::int FROM app.operation WHERE contradicted
     UNION ALL SELECT 'callbacks_waiting', '', count(*)::int FROM app.operation_callback WHERE applied_at IS NULL
     UNION ALL SELECT 'paused_destinations', '', count(*)::int FROM app.operation_health WHERE open_until > now()`));
}
