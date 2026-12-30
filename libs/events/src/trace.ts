// Everything that happened under one correlation id: the events and where each was delivered. Codes and ids only.
import type { EventTx } from "./publish.ts";

export async function traceEvents(tx: EventTx, correlationId: string) {
  const result = await tx.query(
    `SELECT e.id, e.type, e.producer, e.causation_id AS "causationId", e.recorded_at AS "recordedAt",
            d.consumer, d.state, d.attempts, d.last_error AS "lastError", d.processed_at AS "processedAt"
     FROM app.event e LEFT JOIN app.event_delivery d ON d.tenant_id = e.tenant_id AND d.event_id = e.id
     WHERE e.tenant_id = app.current_tenant() AND e.correlation_id = $1 ORDER BY e.seq, d.consumer LIMIT 200`, [correlationId]);
  return (result as { rows: Record<string, unknown>[] }).rows;
}
