// A tenant's inbound connections. The database decides who may change them. The secret itself is placed by whoever runs the
// platform, in the file the reference names; it never passes through here.
type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
const rows = <T>(r: unknown) => (r as { rows: T[] }).rows;

export interface Connection {
  id: string; channel: "webhook" | "email" | "webchat" | "sms" | "voice" | "social"; label: string; maxPerMinute: number; retentionDays: number;
  state: "active" | "revoked"; createdAt: Date; revokedAt: Date | null;
}
export interface NewConnection {
  channel: Connection["channel"]; label: string; secretName: string; maxPerMinute: number; retentionDays: number;
}

export async function listConnections(tx: Tx): Promise<Connection[]> {
  await tx.query("SELECT app.require('customer.administer')");
  return rows<Connection>(await tx.query(
    `SELECT id, channel, label, max_per_minute AS "maxPerMinute", retention_days AS "retentionDays", state,
            created_at AS "createdAt", revoked_at AS "revokedAt" FROM app.inbound_connection ORDER BY created_at`));
}

export async function createConnection(tx: Tx, c: NewConnection): Promise<{ id: string; secretRef: string }> {
  const tenant = rows<{ t: string }>(await tx.query("SELECT app.current_tenant() AS t"))[0]!.t;
  const secretRef = `${tenant}/${c.secretName}`;
  const id = rows<{ id: string }>(await tx.query(
    `INSERT INTO app.inbound_connection (tenant_id, channel, label, secret_ref, max_per_minute, retention_days)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5) RETURNING id`,
    [c.channel, c.label, secretRef, c.maxPerMinute, c.retentionDays]))[0]!.id;
  return { id, secretRef };
}

export async function updateConnection(tx: Tx, id: string, c: { label: string; maxPerMinute: number; retentionDays: number }): Promise<void> {
  const done = rows(await tx.query(
    "UPDATE app.inbound_connection SET label = $2, max_per_minute = $3, retention_days = $4 WHERE id = $1 RETURNING 1",
    [id, c.label, c.maxPerMinute, c.retentionDays]));
  if (done.length === 0) throw new Error("no such connection");
}

/** Final: what it sends afterwards is refused. */
export async function revokeConnection(tx: Tx, id: string): Promise<void> {
  const done = rows(await tx.query("UPDATE app.inbound_connection SET state = 'revoked' WHERE id = $1 RETURNING 1", [id]));
  if (done.length === 0) throw new Error("no such connection");
}
