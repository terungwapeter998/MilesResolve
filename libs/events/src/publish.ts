// Publication is one INSERT in the caller's transaction, so the change and its event commit or vanish together. The database
// sets the producer, category, depth and deliveries, and refuses a role that does not own the type.
import { validateData } from "./contracts.ts";

export interface EventTx {
  query(text: string, params?: unknown[]): Promise<unknown>;
}
export interface NewEvent {
  type: string; version: number; aggregateType: string; aggregateId: string; aggregateVersion?: number;
  correlationId: string; causationId?: string; occurredAt?: string; data: Record<string, unknown>;
}

export async function publish(tx: EventTx, e: NewEvent): Promise<string> {
  const errors = validateData(e.type, e.version, e.data);
  if (errors.length > 0) throw new Error(`event refused: ${errors.join("; ")}`);
  const result = await tx.query(
    `INSERT INTO app.event (tenant_id, type, version, aggregate_type, aggregate_id, aggregate_version,
       correlation_id, causation_id, occurred_at, data)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, $7, coalesce($8::timestamptz, now()), $9) RETURNING id`,
    [e.type, e.version, e.aggregateType, e.aggregateId, e.aggregateVersion ?? null, e.correlationId, e.causationId ?? null,
      e.occurredAt ?? null, JSON.stringify(e.data)]);
  return (result as { rows: { id: string }[] }).rows[0]!.id;
}
