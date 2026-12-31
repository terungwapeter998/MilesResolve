// What BC-08's records say about quality over a window: how often a person corrected an interpretation or one needed review,
// and which languages and intents came in. Codes and ids only; the row holds no words. The caller has checked who may ask.
interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

export interface InterpretationFact {
  id: string; receiptId: string; model: string;
  /** The first language found, or 'unknown' when the result has been erased or names none. */
  language: string;
  primaryIntent: string; corrected: boolean; needsReview: boolean;
}

const LANGUAGE = "coalesce(i.result -> 'languages' -> 0 ->> 'code', 'unknown')";

export async function interpretationQuality(tx: Tx, from: Date, to: Date): Promise<InterpretationFact[]> {
  return rows<InterpretationFact>(await tx.query(
    `SELECT i.id, i.receipt_id AS "receiptId", i.model, ${LANGUAGE} AS language,
            coalesce((SELECT x ->> 'code' FROM jsonb_array_elements(i.result -> 'intents') x WHERE x ->> 'role' = 'primary' LIMIT 1),
                     'none') AS "primaryIntent",
            EXISTS (SELECT 1 FROM app.interpretation_correction c WHERE c.tenant_id = i.tenant_id AND c.interpretation_id = i.id) AS corrected,
            i.status = 'review_required' AS "needsReview"
     FROM app.interpretation i WHERE i.created_at >= $1 AND i.created_at < $2 ORDER BY i.created_at DESC LIMIT 20000`, [from, to]));
}

/** The language of each message's newest interpretation. */
export async function languagesOfReceipts(tx: Tx, receiptIds: readonly string[]): Promise<Map<string, string>> {
  if (receiptIds.length === 0) return new Map();
  return new Map(rows<{ receiptId: string; language: string }>(await tx.query(
    `SELECT DISTINCT ON (i.receipt_id) i.receipt_id AS "receiptId", ${LANGUAGE} AS language FROM app.interpretation i
     WHERE i.receipt_id = ANY ($1::uuid[]) ORDER BY i.receipt_id, i.generation DESC`, [receiptIds])).map((r) => [r.receiptId, r.language]));
}
