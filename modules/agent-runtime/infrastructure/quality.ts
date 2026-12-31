// How agent runs ended over a window. Ids, states and codes only. The caller has checked who may ask.
interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }

export interface AgentFact { taskId: string; receiptId: string; handedOff: boolean; failed: boolean }

export async function agentQuality(tx: Tx, from: Date, to: Date): Promise<AgentFact[]> {
  return ((await tx.query(
    `SELECT r.task_id AS "taskId", r.receipt_id AS "receiptId",
            r.state = 'handed_off' OR EXISTS (SELECT 1 FROM app.agent_handoff h WHERE h.tenant_id = r.tenant_id AND h.task_id = r.task_id)
              AS "handedOff",
            r.state IN ('failed', 'timed_out', 'requires_review') AS failed
     FROM app.agent_run r WHERE r.state IN ('completed', 'handed_off', 'failed', 'timed_out', 'requires_review')
       AND r.updated_at >= $1 AND r.updated_at < $2 ORDER BY r.updated_at DESC LIMIT 20000`, [from, to])) as { rows: AgentFact[] }).rows;
}
