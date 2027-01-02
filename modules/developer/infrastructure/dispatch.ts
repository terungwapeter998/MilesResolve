// Sends due webhook deliveries through the platform's one way out (HTTPS, no redirects, no private addresses). Delivery is
// at least once: a lost answer is tried again under the same event id. A 2xx means received, not processed.
import { exchange } from "../../../libs/transport/src/https.ts";
import { backoff, endpointSecret, MAX_ATTEMPTS, signatureHeader } from "../domain/keys.ts";

export interface Db { query(text: string, params?: unknown[]): Promise<unknown> }
const all = async <T>(db: Db, text: string, params?: unknown[]) => ((await db.query(text, params)) as { rows: T[] }).rows;

interface Due {
  tenant: string; id: string; endpoint: string; url: string; body: unknown; attempts: number;
  version: number; both: boolean;
}

export async function deliver(db: Db, master: string, log: (name: string, fields?: Record<string, string | number>) => void,
  send: typeof exchange = exchange): Promise<number> {
  // Claiming pushes next_at ahead, so another worker does not take the same row. At most five per address a round, so one
  // slow receiver does not use the whole batch.
  const due = await all<Due>(db, `
    WITH ready AS (
      SELECT d.tenant_id, d.id, row_number() OVER (PARTITION BY d.tenant_id, d.endpoint_id ORDER BY d.next_at) AS nth, d.next_at
      FROM app.webhook_delivery d JOIN app.webhook_endpoint e ON e.tenant_id = d.tenant_id AND e.id = d.endpoint_id AND e.state = 'active'
      WHERE d.state = 'pending' AND d.next_at <= now() AND app.webhook_may_send(d.tenant_id) ORDER BY d.next_at LIMIT 500),
    taken AS (
      SELECT d.tenant_id, d.id FROM app.webhook_delivery d
      JOIN ready r ON r.tenant_id = d.tenant_id AND r.id = d.id AND r.nth <= 5
      WHERE d.state = 'pending' AND d.next_at <= now() ORDER BY r.next_at LIMIT 20 FOR UPDATE OF d SKIP LOCKED)
    UPDATE app.webhook_delivery d SET next_at = now() + interval '2 minutes', attempts = d.attempts + 1
    FROM taken, app.webhook_endpoint e
    WHERE d.tenant_id = taken.tenant_id AND d.id = taken.id AND e.tenant_id = d.tenant_id AND e.id = d.endpoint_id
    RETURNING d.tenant_id AS tenant, d.id, d.endpoint_id AS endpoint, e.url, d.body, d.attempts,
      e.secret_version AS version, coalesce(e.previous_until > now(), false) AS both`);

  await Promise.all(due.map(async (d) => {
    const body = JSON.stringify(d.body);
    const secrets = [endpointSecret(master, d.tenant, d.endpoint, d.version),
      ...(d.both && d.version > 1 ? [endpointSecret(master, d.tenant, d.endpoint, d.version - 1)] : [])];
    const answer = await send({ method: "POST", url: d.url, body: new TextEncoder().encode(body), headers: {
      "content-type": "application/json", "user-agent": "MilesResolve-Webhooks/1",
      "mr-delivery": d.id, "mr-signature": signatureHeader(secrets, Math.floor(Date.now() / 1000), body),
    } });
    const status = "status" in answer ? answer.status : null;
    const ok = status !== null && status >= 200 && status < 300;
    const code = "error" in answer ? answer.code : ok ? null : "refused";
    const last = !ok && d.attempts >= MAX_ATTEMPTS;
    await db.query(`UPDATE app.webhook_delivery SET state = $3, last_status = $4, last_code = $5,
        next_at = now() + make_interval(secs => $6), delivered_at = CASE WHEN $3 = 'delivered' THEN now() END
      WHERE tenant_id = $1 AND id = $2 AND state = 'pending'`,
      [d.tenant, d.id, ok ? "delivered" : last ? "exhausted" : "pending", status, code, ok ? 0 : backoff(d.attempts)]);
    // an address that keeps failing is paused, and says so on the screen
    if (ok) await db.query("UPDATE app.webhook_endpoint SET failures = 0 WHERE tenant_id = $1 AND id = $2 AND failures > 0", [d.tenant, d.endpoint]);
    else if (last) {
      await db.query(`UPDATE app.webhook_endpoint SET failures = failures + 1,
          state = CASE WHEN failures + 1 >= 20 THEN 'paused' ELSE state END WHERE tenant_id = $1 AND id = $2 AND state = 'active'`,
        [d.tenant, d.endpoint]);
    }
    log("webhook.attempt", { outcome: ok ? "delivered" : last ? "exhausted" : "retry" });
  }));
  return due.length;
}

/** Finished deliveries and the request log are kept thirty days. */
export async function purge(db: Db): Promise<void> {
  await db.query("DELETE FROM app.webhook_delivery WHERE state <> 'pending' AND created_at < now() - interval '30 days'");
  await db.query("DELETE FROM app.api_request WHERE at < now() - interval '30 days'");
  await db.query("DELETE FROM app.api_window WHERE minute < now() - interval '1 hour'");
}

export async function developerStats(db: Db) {
  const [s] = await all<{ due: number; exhausted: number }>(db, `SELECT
    count(*) FILTER (WHERE state = 'pending' AND next_at < now() - interval '5 minutes')::int AS due,
    count(*) FILTER (WHERE state = 'exhausted' AND created_at > now() - interval '1 day')::int AS exhausted
    FROM app.webhook_delivery`);
  return s!;
}
