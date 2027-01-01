// Translations asked for by a person. A translation is shown to staff and never sent by itself: to use one for a customer, a
// person copies it into their reply.
import { enqueue, rows, type Tx } from "./run.ts";

export async function requestTranslation(tx: Tx, receiptId: string, language: string, sourceText: string | null, correlationId: string) {
  await tx.query("SELECT app.require('ai.use')");
  const { n } = rows<{ n: number }>(await tx.query(
    "SELECT count(*)::int AS n FROM app.ai_task WHERE task = 'translate' AND receipt_id = $1", [receiptId]))[0]!;
  const id = await enqueue(tx, "translate", receiptId, correlationId, n);
  if (!id) return null; // somebody else asked at the same moment
  await tx.query(
    `INSERT INTO app.ai_translation_request (tenant_id, task_id, receipt_id, target_language, source_text)
     VALUES (app.current_tenant(), $1, $2, $3, $4)`, [id, receiptId, language, sourceText]);
  return id;
}

export interface Translation {
  receiptId: string; language: string; sourceLanguage: string; fromDraft: boolean; translation: string; model: string; createdAt: Date;
}
export async function translationsFor(tx: Tx, receiptIds: readonly string[]): Promise<Translation[]> {
  await tx.query("SELECT app.require('ai.read')");
  return rows<Translation>(await tx.query(
    `SELECT receipt_id AS "receiptId", target_language AS language, source_language AS "sourceLanguage", from_draft AS "fromDraft",
            translation, model, created_at AS "createdAt"
     FROM app.ai_translation WHERE receipt_id = ANY ($1::uuid[]) ORDER BY created_at DESC LIMIT 100`, [receiptIds]));
}
