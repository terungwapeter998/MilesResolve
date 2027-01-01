// Delivery. The claim commits the attempt and a lease first (so a handler that kills the process is still counted); the handler
// then runs in one tenant transaction with the "processed" mark, so its database effect happens once. Handlers must not call
// other systems: nothing outside the database is covered by that guarantee.
import { withTenant, type Pool } from "../../tenant-context/src/with-tenant.ts";
import { withTrace } from "../../foundation/src/trace.ts";
import { validateData } from "./contracts.ts";
import { PermanentError, classify, retryDelaySeconds } from "./retry.ts";
import type { EventTx } from "./publish.ts";

export interface Envelope {
  id: string; tenantId: string; type: string; version: number; category: string; producer: string;
  aggregate: { type: string; id: string; version: number | null };
  correlationId: string; causationId: string | null; occurredAt: Date; recordedAt: Date;
  data: Record<string, unknown>;
}
export interface Consumer {
  name: string;
  accepts: Record<string, number[]>; // event type -> schema versions this code understands
  handle(event: Envelope, tx: EventTx): Promise<void>;
}
export interface RelayDeps {
  relayPool: { query(text: string, params?: unknown[]): Promise<unknown> }; // role mr_relay
  appPool: Pool;                                                            // role mr_app
  mintToken(tenantId: string): string;
  consumers: Consumer[];
  batch?: number; perTenant?: number; leaseSeconds?: number; maxAttempts?: number;
  backoff?: { baseSeconds: number; maxSeconds: number };
  log?(name: string, fields: Record<string, string | number>): void;
}
export interface RelayResult { claimed: number; processed: number; retried: number; parked: number; superseded: number }

interface Claim { tenant_id: string; consumer: string; event_id: string; attempts: number }
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

export async function relayOnce(deps: RelayDeps): Promise<RelayResult> {
  const { batch = 20, perTenant = 5, leaseSeconds = 120, maxAttempts = 8 } = deps;
  const backoff = deps.backoff ?? { baseSeconds: 5, maxSeconds: 3600 };
  const log = deps.log ?? (() => {});
  const byName = new Map(deps.consumers.map((c) => [c.name, c]));
  const claims = rows<Claim>(await deps.relayPool.query(
    "SELECT tenant_id, consumer, event_id, attempts FROM events.claim($1, $2, $3, $4)",
    [[...byName.keys()], batch, perTenant, leaseSeconds]));
  const result: RelayResult = { claimed: claims.length, processed: 0, retried: 0, parked: 0, superseded: 0 };

  // Fenced by the attempt number: a worker whose lease was taken over changes nothing.
  const fail = async (c: Claim, code: string, park: boolean) => {
    const delay = park ? 0 : retryDelaySeconds(c.attempts, backoff);
    const updated = rows(await deps.relayPool.query(
      `UPDATE app.event_delivery SET state = $5, last_error = $6, available_at = now() + make_interval(secs => $7)
       WHERE tenant_id = $1 AND consumer = $2 AND event_id = $3 AND attempts = $4 AND state = 'pending' RETURNING 1`,
      [c.tenant_id, c.consumer, c.event_id, c.attempts, park ? "parked" : "pending", code, delay]));
    if (updated.length === 0) return void result.superseded++;
    result[park ? "parked" : "retried"]++;
    log(park ? "event.parked" : "event.retry", { consumer: c.consumer, eventId: c.event_id, tenantId: c.tenant_id, code, attempt: c.attempts });
  };

  // One at a time: concurrency is the number of relay processes, each bounded by its batch.
  for (const c of claims) {
    const consumer = byName.get(c.consumer)!;
    if (c.attempts > maxAttempts) {
      await fail(c, "attempts_exhausted", true);
      continue;
    }
    try {
      const done = await withTenant(deps.appPool, deps.mintToken(c.tenant_id), async (tx) => {
        const locked = rows(await tx.query(
          `SELECT 1 FROM app.event_delivery WHERE tenant_id = app.current_tenant() AND consumer = $1 AND event_id = $2
             AND attempts = $3 AND state = 'pending' FOR UPDATE`, [c.consumer, c.event_id, c.attempts]));
        if (locked.length === 0) return false;
        const found = rows<Record<string, unknown>>(await tx.query(
          `SELECT id, tenant_id, type, version, category, producer, aggregate_type, aggregate_id, aggregate_version,
                  correlation_id, causation_id, occurred_at, recorded_at, data
           FROM app.event WHERE tenant_id = app.current_tenant() AND id = $1`, [c.event_id]))[0];
        if (!found) throw new PermanentError("event_missing");
        const type = found.type as string, version = found.version as number;
        if (!consumer.accepts[type]?.includes(version)) throw new PermanentError("unsupported_version");
        if (validateData(type, version, found.data).length > 0) throw new PermanentError("contract_violation");
        const traced = rows<{ id: string }>(await tx.query("SELECT app.adopt_trace($1) AS id", [c.event_id]))[0]?.id;
        await withTrace(traced || undefined, () => consumer.handle({
          id: found.id as string, tenantId: found.tenant_id as string, type, version,
          category: found.category as string, producer: found.producer as string,
          aggregate: { type: found.aggregate_type as string, id: found.aggregate_id as string,
            version: found.aggregate_version === null ? null : Number(found.aggregate_version) },
          correlationId: found.correlation_id as string, causationId: found.causation_id as string | null,
          occurredAt: found.occurred_at as Date, recordedAt: found.recorded_at as Date,
          data: found.data as Record<string, unknown>,
        }, tx));
        await tx.query(`UPDATE app.event_delivery SET state = 'processed'
                        WHERE tenant_id = app.current_tenant() AND consumer = $1 AND event_id = $2`, [c.consumer, c.event_id]);
        return true;
      });
      if (done) {
        result.processed++;
        log("event.processed", { consumer: c.consumer, eventId: c.event_id, tenantId: c.tenant_id, attempt: c.attempts });
      } else result.superseded++;
    } catch (error) {
      const { permanent, code } = classify(error);
      await fail(c, code, permanent || c.attempts >= maxAttempts);
    }
  }
  return result;
}
