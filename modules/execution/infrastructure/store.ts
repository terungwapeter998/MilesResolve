// Actions. Every rule is a database trigger; these statements only ask.
import type { Verdict } from "../domain/outcome.ts";

export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T = Record<string, unknown>>(r: unknown) => (r as { rows: T[] }).rows;

export async function requestSend(tx: Tx, proposalId: string, reason: string) {
  return rows<{ id: string; state: string; refusals: string[] }>(await tx.query(
    `INSERT INTO app.action (tenant_id, proposal_id, receipt_id, connection_id, content_sha256, endpoint_sha256, state, requested_by, request_reason)
     VALUES (app.current_tenant(), $1, $1, $1, '', '', 'denied', app.current_principal(), $2) RETURNING id, state, refusals`,
    [proposalId, reason]))[0]!;
}

export async function cancelSend(tx: Tx, actionId: string) {
  const done = await tx.query(
    "UPDATE app.action SET state = 'cancelled' WHERE id = $1 AND state IN ('awaiting_approval', 'approved') RETURNING id", [actionId]);
  if (rows(done).length === 0) throw new Error("no such send that can still be cancelled");
}

export async function listActions(tx: Tx) {
  await tx.query("SELECT app.require('action.read')");
  await tx.query("SELECT app.require('ai.read')"); // the text is shown to whoever approves it
  return rows(await tx.query(
    `SELECT a.id, a.proposal_id AS "proposalId", a.state, a.refusals, a.content_sha256 AS "contentSha256", a.requested_by AS "requestedBy",
       a.request_reason AS "requestReason", a.outcome_code AS "outcomeCode", a.reconciliation, a.created_at AS "createdAt",
       a.finished_at AS "finishedAt", p.payload ->> 'reply' AS text, p.risk, e.url
     FROM app.action a
     JOIN app.ai_proposal p ON p.tenant_id = a.tenant_id AND p.id = a.proposal_id
     LEFT JOIN app.delivery_endpoint e ON e.tenant_id = a.tenant_id AND e.connection_id = a.connection_id
     ORDER BY a.created_at DESC LIMIT 100`));
}

/** Approved drafts that nobody has a live send for. */
export async function sendable(tx: Tx) {
  await tx.query("SELECT app.require('action.read')");
  await tx.query("SELECT app.require('ai.read')");
  return rows(await tx.query(
    `SELECT p.id, p.receipt_id AS "receiptId", p.risk, p.payload ->> 'reply' AS text, p.reviewed_at AS "reviewedAt"
     FROM app.ai_proposal p
     WHERE p.state = 'approved' AND p.kind IN ('reply_draft', 'cited_reply', 'agent_reply') AND p.payload ->> 'reply' IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM app.action a WHERE a.tenant_id = p.tenant_id AND a.proposal_id = p.id
                       AND a.state NOT IN ('denied', 'rejected', 'cancelled', 'expired', 'failed'))
     ORDER BY p.reviewed_at DESC LIMIT 50`));
}

export interface Claimed { id: string; url: string; secretRef: string; text: string; receiptId: string; inReplyTo: string }

/** Takes one approved send, if it still qualifies. Commit this before sending: from then on it is never taken again. */
export async function claimNext(tx: Tx): Promise<Claimed | "refused" | null> {
  const next = rows<{ id: string }>(await tx.query(
    "SELECT id FROM app.action WHERE state = 'approved' ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED"))[0];
  if (!next) return null;
  const after = rows<{ state: string }>(await tx.query("UPDATE app.action SET state = 'executing' WHERE id = $1 RETURNING state", [next.id]))[0];
  if (after?.state !== "executing") return "refused";
  return rows<Claimed>(await tx.query(
    `SELECT a.id, e.url, e.secret_ref AS "secretRef", p.payload ->> 'reply' AS text, a.receipt_id AS "receiptId",
       i.provider_message_id AS "inReplyTo"
     FROM app.action a
     JOIN app.ai_proposal p ON p.tenant_id = a.tenant_id AND p.id = a.proposal_id
     JOIN app.inbound_receipt i ON i.tenant_id = a.tenant_id AND i.id = a.receipt_id
     JOIN app.delivery_endpoint e ON e.tenant_id = a.tenant_id AND e.connection_id = a.connection_id
     WHERE a.id = $1`, [next.id]))[0]!;
}

export async function finish(tx: Tx, actionId: string, v: Verdict) {
  await tx.query("UPDATE app.action SET state = $2, outcome_code = $3, provider_status = $4 WHERE id = $1 AND state = 'executing'",
    [actionId, v.state, v.code, v.status]);
}

/** A send whose worker stopped is unknown, not retried. Old requests and lapsed approvals expire. */
export async function sweep(tx: Tx) {
  await tx.query(
    "UPDATE app.action SET state = 'unknown', outcome_code = 'worker_stopped' WHERE state = 'executing' AND started_at < now() - interval '10 minutes'");
  await tx.query(
    `UPDATE app.action a SET state = 'expired' WHERE (a.state = 'awaiting_approval' AND a.created_at < now() - interval '72 hours')
       OR (a.state = 'approved' AND NOT EXISTS (SELECT 1 FROM app.approval x WHERE x.tenant_id = a.tenant_id AND x.action_id = a.id
           AND x.decision = 'approved' AND x.expires_at > now()))`);
}

/** A person who has checked with the receiving system records what happened. */
export async function reconcile(tx: Tx, actionId: string, wasSent: boolean, how: string) {
  const done = await tx.query("UPDATE app.action SET state = $2, reconciliation = $3 WHERE id = $1 AND state = 'unknown' RETURNING id",
    [actionId, wasSent ? "succeeded" : "failed", how]);
  if (rows(done).length === 0) throw new Error("no such send with an unknown outcome");
}
