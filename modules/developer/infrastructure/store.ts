// What a workspace administers: API clients, webhook addresses and their deliveries. The database checks every permission.
import { endpointSecret, keyHash, newApiKey } from "../domain/keys.ts";

export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
const all = async <T>(tx: Tx, text: string, params?: unknown[]) => ((await tx.query(text, params)) as { rows: T[] }).rows;

export const EVENT_TYPES = ["message.received", "action.state_changed", "workflow.finished"] as const;
export const SCOPES = ["cases.read", "cases.write"] as const;

export async function overview(tx: Tx) {
  await tx.query("SELECT app.require('developer.read')");
  return {
    clients: await all(tx, `SELECT id, name, scopes, rate_per_minute AS "ratePerMinute", created_at AS "createdAt", revoked_at AS "revokedAt"
      FROM app.api_client ORDER BY created_at DESC LIMIT 100`),
    endpoints: await all(tx, `SELECT id, url, events, state, secret_version AS "secretVersion", failures, created_at AS "createdAt"
      FROM app.webhook_endpoint WHERE state <> 'removed' ORDER BY created_at LIMIT 20`),
    deliveries: await all(tx, `SELECT id, endpoint_id AS "endpointId", type, state, attempts, next_at AS "nextAt",
        last_status AS "lastStatus", last_code AS "lastCode", created_at AS "createdAt"
      FROM app.webhook_delivery ORDER BY created_at DESC LIMIT 100`),
    residency: (await all(tx, "SELECT region, profile, external_delivery AS \"externalDelivery\" FROM app.residency()"))[0] ?? null,
    eventTypes: EVENT_TYPES, scopes: SCOPES,
  };
}

/** The key is returned once; only its digest is kept. */
export async function createClient(tx: Tx, name: string, scopes: string[], days: number) {
  const key = newApiKey();
  const [made] = await all<{ id: string }>(tx, "SELECT app.create_api_client($1, $2, $3, $4) AS id", [name, scopes, keyHash(key), days]);
  return { id: made!.id, key };
}
export async function rotateKey(tx: Tx, clientId: string, days: number, retireOld: boolean) {
  const key = newApiKey();
  await tx.query("SELECT app.rotate_api_key($1, $2, $3, $4)", [clientId, keyHash(key), days, retireOld]);
  return { id: clientId, key };
}
export async function revokeClient(tx: Tx, clientId: string) {
  await tx.query("SELECT app.revoke_api_client($1)", [clientId]);
}

export async function addEndpoint(tx: Tx, master: string, url: string, events: string[]) {
  const [made] = await all<{ id: string; tenant: string }>(tx, `INSERT INTO app.webhook_endpoint (tenant_id, url, events, created_by)
    VALUES (app.current_tenant(), $1, $2, app.current_principal()) RETURNING id, tenant_id AS tenant`, [url, events]);
  return { id: made!.id, secret: endpointSecret(master, made!.tenant, made!.id, 1) };
}
/** The old secret keeps signing beside the new one for a day. */
export async function rotateSecret(tx: Tx, master: string, endpointId: string) {
  const [row] = await all<{ tenant: string; version: number }>(tx, `UPDATE app.webhook_endpoint
    SET secret_version = secret_version + 1, previous_until = now() + interval '24 hours'
    WHERE id = $1 AND state <> 'removed' RETURNING tenant_id AS tenant, secret_version AS version`, [endpointId]);
  if (!row) throw new Error("no such address");
  return { id: endpointId, secret: endpointSecret(master, row.tenant, endpointId, row.version) };
}
export async function setEndpointState(tx: Tx, endpointId: string, state: "active" | "paused" | "removed") {
  const done = await all(tx, "UPDATE app.webhook_endpoint SET state = $2, failures = 0 WHERE id = $1 AND state <> 'removed' RETURNING id",
    [endpointId, state]);
  if (!done.length) throw new Error("no such address");
}
/** Sends the same event again under the same id, so a receiver that has it can ignore it. */
export async function replay(tx: Tx, deliveryId: string) {
  const done = await all(tx, `UPDATE app.webhook_delivery SET state = 'pending', attempts = 0, next_at = now()
    WHERE id = $1 AND state IN ('delivered', 'exhausted') RETURNING id`, [deliveryId]);
  if (!done.length) throw new Error("only a delivered or exhausted delivery can be sent again");
}
