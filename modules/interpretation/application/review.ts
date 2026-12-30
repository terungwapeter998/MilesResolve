// What people do with interpretations: see which wait for them, say what was right, and read several together. The database
// decides who may write a correction and keeps it from being changed.
import { INTENT_CODES, TOPIC_CODES, URGENCY_KINDS } from "../../../libs/interpretation/src/contract.ts";
import { checkCorrection, type Correction } from "../domain/correction.ts";
import { rollUp, type Current } from "../domain/rollup.ts";

interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

export const correctionChoices = { intents: INTENT_CODES, topics: TOPIC_CODES, urgency: URGENCY_KINDS };

/** Current interpretations marked for review that nobody has corrected: urgent ones first, then the longest waiting. */
export async function reviewQueue(tx: Tx) {
  await tx.query("SELECT app.require('ai.read')");
  return rows(await tx.query(
    `SELECT i.id, i.receipt_id AS "receiptId", i.generation, i.result, i.model, i.created_at AS "createdAt"
     FROM app.interpretation i
     WHERE i.status = 'review_required' AND i.has_result
       AND NOT EXISTS (SELECT 1 FROM app.interpretation n
                       WHERE n.tenant_id = i.tenant_id AND n.receipt_id = i.receipt_id AND n.generation > i.generation)
       AND NOT EXISTS (SELECT 1 FROM app.interpretation_correction c WHERE c.tenant_id = i.tenant_id AND c.interpretation_id = i.id)
     ORDER BY (jsonb_array_length(i.result -> 'urgencySignals') > 0) DESC, i.created_at
     LIMIT 100`));
}

/** Null when the codes are not allowed. A later correction of the same interpretation takes the place of an earlier one. */
export async function correct(tx: Tx, interpretationId: string, input: Correction): Promise<string | null> {
  await tx.query("SELECT app.require('ai.review')");
  const checked = checkCorrection(input);
  if (!checked) return null;
  return rows<{ id: string }>(await tx.query(
    `INSERT INTO app.interpretation_correction (tenant_id, interpretation_id, result)
     VALUES (app.current_tenant(), $1, $2) RETURNING id`, [interpretationId, JSON.stringify(checked)]))[0]!.id;
}

/** The current interpretation of each of these messages, rolled up. Messages without one are left out. */
export async function findingsFor(tx: Tx, receiptIds: readonly string[]) {
  await tx.query("SELECT app.require('ai.read')");
  const current = rows<Current>(await tx.query(
    `SELECT DISTINCT ON (i.receipt_id) i.receipt_id AS "receiptId", i.status, i.result,
       (SELECT c.result FROM app.interpretation_correction c WHERE c.tenant_id = i.tenant_id AND c.interpretation_id = i.id
        ORDER BY c.seq DESC LIMIT 1) AS correction
     FROM app.interpretation i WHERE i.receipt_id = ANY ($1::uuid[])
     ORDER BY i.receipt_id, i.generation DESC`, [receiptIds]));
  return rollUp(current.filter((m) => m.result !== null));
}

/** Figures for the worker's metrics, over all tenants. Run as mr_maintenance: it can count and no more. */
export async function interpretationStats(db: Pick<Tx, "query">): Promise<{ kind: string; value: number }[]> {
  return rows<{ kind: string; value: number }>(await db.query(
    `WITH waiting AS (
       SELECT i.created_at FROM app.interpretation i
       WHERE i.status = 'review_required' AND i.has_result
         AND NOT EXISTS (SELECT 1 FROM app.interpretation n
                         WHERE n.tenant_id = i.tenant_id AND n.receipt_id = i.receipt_id AND n.generation > i.generation)
         AND NOT EXISTS (SELECT 1 FROM app.interpretation_correction c WHERE c.tenant_id = i.tenant_id AND c.interpretation_id = i.id))
     SELECT 'review_waiting' AS kind, count(*)::int AS value FROM waiting
     UNION ALL SELECT 'review_oldest_seconds', coalesce(extract(epoch FROM now() - min(created_at)), 0)::int FROM waiting
     UNION ALL SELECT 'completed_last_hour', count(*)::int FROM app.interpretation
       WHERE status = 'completed' AND created_at > now() - interval '1 hour'
     UNION ALL SELECT 'review_required_last_hour', count(*)::int FROM app.interpretation
       WHERE status = 'review_required' AND created_at > now() - interval '1 hour'
     UNION ALL SELECT 'corrected_last_day', count(DISTINCT interpretation_id)::int FROM app.interpretation_correction
       WHERE created_at > now() - interval '1 day'`));
}
