// What BC-07's own records say about quality over a window: tasks that failed, requests that failed, and what people did with
// drafts. Codes and ids only. The caller has checked who may ask; row security keeps it to one workspace.
interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;
const LIMIT = 20_000; // the newest of each; a busier window is judged on those

export interface AiFact {
  signal: "proposal_rejected" | "task_failed" | "request_failed";
  capability: string; model: string; hit: boolean; receiptId: string;
  /** Set for drafts, which a person can look at again. */
  proposalId: string | null;
}

const LAST_MODEL = `coalesce((SELECT a.model FROM app.ai_attempt a WHERE a.tenant_id = t.tenant_id AND a.task_id = t.id
  ORDER BY a.started_at DESC LIMIT 1), 'none')`;

export async function aiQuality(tx: Tx, from: Date, to: Date): Promise<AiFact[]> {
  const drafts = rows<AiFact>(await tx.query(
    `SELECT 'proposal_rejected' AS signal, t.task AS capability, ${LAST_MODEL} AS model, p.state = 'rejected' AS hit,
            p.receipt_id AS "receiptId", p.id AS "proposalId"
     FROM app.ai_proposal p JOIN app.ai_task t ON t.tenant_id = p.tenant_id AND t.id = p.task_id
     WHERE p.state IN ('approved', 'rejected') AND p.reviewed_at >= $1 AND p.reviewed_at < $2
     ORDER BY p.reviewed_at DESC LIMIT ${LIMIT}`, [from, to]));
  const tasks = rows<AiFact>(await tx.query(
    `SELECT 'task_failed' AS signal, t.task AS capability, ${LAST_MODEL} AS model, t.status = 'failed' AS hit,
            t.receipt_id AS "receiptId", NULL AS "proposalId"
     FROM app.ai_task t WHERE t.status IN ('succeeded', 'failed') AND t.finished_at >= $1 AND t.finished_at < $2
     ORDER BY t.finished_at DESC LIMIT ${LIMIT}`, [from, to]));
  const requests = rows<AiFact>(await tx.query(
    `SELECT 'request_failed' AS signal, t.task AS capability, a.model, a.outcome <> 'ok' AS hit, t.receipt_id AS "receiptId",
            NULL AS "proposalId"
     FROM app.ai_attempt a JOIN app.ai_task t ON t.tenant_id = a.tenant_id AND t.id = a.task_id
     WHERE a.outcome IS NOT NULL AND a.finished_at >= $1 AND a.finished_at < $2
     ORDER BY a.finished_at DESC LIMIT ${LIMIT}`, [from, to]));
  return [...drafts, ...tasks, ...requests];
}

/** The model that last answered each task. */
export async function modelsOfTasks(tx: Tx, taskIds: readonly string[]): Promise<Map<string, string>> {
  if (taskIds.length === 0) return new Map();
  return new Map(rows<{ taskId: string; model: string }>(await tx.query(
    `SELECT DISTINCT ON (task_id) task_id AS "taskId", model FROM app.ai_attempt WHERE task_id = ANY ($1::uuid[])
     ORDER BY task_id, started_at DESC`, [taskIds])).map((r) => [r.taskId, r.model]));
}
