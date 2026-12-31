// Model-written summaries of a conversation. The host says which messages belong together; this only asks for and reads the
// summary. The database checks that the workspace switched summaries on, and removes a summary when any of its messages is
// erased.
import { enqueue, rows, type Tx } from "./run.ts";

const MAX_MESSAGES = 100; // the newest, when a conversation is longer

/**
 * Asks for a summary of these messages, given oldest first. A summary already queued or running for the conversation is
 * returned as it is. `correlationId` ties the work to what asked for it.
 */
export async function requestSummary(tx: Tx, conversationId: string, receiptIds: readonly string[], correlationId: string): Promise<string> {
  await tx.query("SELECT app.require('ai.use')");
  const latest = async () => rows<{ id: string; generation: number; status: string }>(await tx.query(
    `SELECT id, generation, status FROM app.ai_task WHERE task = 'conversation_summary' AND receipt_id = $1
     ORDER BY generation DESC LIMIT 1`, [conversationId]))[0];
  const last = await latest();
  if (last && (last.status === "queued" || last.status === "running")) return last.id;
  const id = await enqueue(tx, "conversation_summary", conversationId, correlationId, last ? last.generation + 1 : 0);
  if (!id) return (await latest())!.id; // somebody else asked at the same moment, and gave it its messages
  await tx.query(
    `INSERT INTO app.ai_summary_source (tenant_id, task_id, receipt_id, position)
     SELECT app.current_tenant(), $1, s.id, s.position FROM unnest($2::uuid[]) WITH ORDINALITY AS s(id, position)`,
    [id, receiptIds.slice(-MAX_MESSAGES)]);
  return id;
}

export interface Summary {
  taskId: string; points: { text: string; receiptIds: string[] }[]; receiptIds: string[];
  model: string; promptVersion: number; createdAt: Date;
}

/** The newest summary of a conversation and the messages it was made from, or null. */
export async function summaryFor(tx: Tx, conversationId: string): Promise<Summary | null> {
  await tx.query("SELECT app.require('ai.read')");
  return rows<Summary>(await tx.query(
    `SELECT s.task_id AS "taskId", s.points, s.model, s.prompt_version AS "promptVersion", s.created_at AS "createdAt",
       (SELECT json_agg(x.receipt_id ORDER BY x.position) FROM app.ai_summary_source x
        WHERE x.tenant_id = s.tenant_id AND x.task_id = s.task_id) AS "receiptIds"
     FROM app.ai_summary s WHERE s.conversation_id = $1 ORDER BY s.created_at DESC LIMIT 1`, [conversationId]))[0] ?? null;
}
