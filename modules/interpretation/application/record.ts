// Stores what a model said about one message, after checking it, inside the caller's transaction. Writes nothing when the
// answer is rejected. The database decides who may write and keeps the row from ever being changed.
import { createHash } from "node:crypto";
import { publish } from "../../../libs/events/src/publish.ts";
import type { Span } from "../../../libs/foundation/src/sensitive-text.ts";
import { SCHEMA_VERSION, TAXONOMY_VERSION, type Answer } from "../../../libs/interpretation/src/contract.ts";
import { interpret } from "../domain/interpret.ts";

interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

export interface Incoming {
  taskId: string; receiptId: string; generation: number; value: Record<string, unknown>; // already checked against OUTPUT_SCHEMA
  sent: string; original: string; spans: Span[]; riskReasons: string[];
  model: string; promptVersion: number; routeVersion: number; correlationId: string;
}

export async function record(tx: Tx, input: Incoming): Promise<string | null> {
  const outcome = interpret(input.value as unknown as Answer, input);
  if (!outcome.ok) return outcome.problem;
  const id = rows<{ id: string }>(await tx.query(
    `INSERT INTO app.interpretation (tenant_id, receipt_id, generation, task_id, status, text_sha256, schema_version,
       taxonomy_version, prompt_version, route_version, model, result)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
    [input.receiptId, input.generation, input.taskId, outcome.status, createHash("sha256").update(input.original).digest("hex"),
      SCHEMA_VERSION, TAXONOMY_VERSION, input.promptVersion, input.routeVersion, input.model, JSON.stringify(outcome.result)]))[0]!.id;
  await publish(tx, { type: "interpretation.completed", version: 1, aggregateType: "interpretation", aggregateId: id,
    aggregateVersion: input.generation + 1, correlationId: input.correlationId,
    data: { interpretationId: id, receiptId: input.receiptId, status: outcome.status } });
  return null;
}

/** Every generation for a message, newest first. Only the newest is current. */
export async function interpretationsFor(tx: Tx, receiptId: string) {
  await tx.query("SELECT app.require('ai.read')");
  return rows<{ id: string; generation: number; current: boolean; status: string; result: unknown }>(await tx.query(
    `SELECT i.id, i.generation, i.generation = max(i.generation) OVER () AS current, i.status, i.result, i.text_sha256 AS "textSha256",
       i.schema_version AS "schemaVersion", i.taxonomy_version AS "taxonomyVersion", i.prompt_version AS "promptVersion",
       i.route_version AS "routeVersion", i.model, i.created_at AS "createdAt",
       (SELECT json_build_object('result', c.result, 'createdAt', c.created_at, 'correctedBy', c.corrected_by)
        FROM app.interpretation_correction c WHERE c.tenant_id = i.tenant_id AND c.interpretation_id = i.id
        ORDER BY c.seq DESC LIMIT 1) AS correction
     FROM app.interpretation i WHERE i.receipt_id = $1 ORDER BY i.generation DESC`, [receiptId]));
}
