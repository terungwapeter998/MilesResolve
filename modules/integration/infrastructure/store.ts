// What people do with connectors. Every check that matters is in the database; this only asks.
import { hostOf, mappingFaults } from "../domain/connector.ts";
import { providers } from "../domain/providers.ts";

export interface Tx { query(text: string, params?: unknown[]): Promise<unknown> }
export const rows = async <T>(tx: Tx, text: string, params: unknown[] = []) => ((await tx.query(text, params)) as { rows: T[] }).rows;

export class Refused extends Error { code = "55000"; }

const need = async <T>(tx: Tx, text: string, params: unknown[]) => {
  const found = (await rows<T>(tx, text, params))[0];
  if (!found) throw new Error("no such installation, or you may not do that"); // answered as not found
  return found;
};
const me = "app.current_principal()";

export async function catalogue(tx: Tx) {
  const approved = await rows<{ connector: string; version: number; state: string; verified: string }>(tx,
    "SELECT connector, version, state, verified_against AS verified FROM integration.connector ORDER BY connector, version");
  return approved.flatMap((a) => {
    const m = providers[a.connector]?.manifest;
    return m && m.version === a.version ? [{ ...m, state: a.state, verified: a.verified, needsAccount: m.host.startsWith(".") }] : [];
  });
}

export const installations = (tx: Tx) => rows(tx,
  `SELECT i.id, i.connector, i.version, i.label, i.state, i.account, i.credential_ref AS "credentialRef",
     i.webhook_secret_ref AS "webhookSecretRef", i.sync_every_hours AS "syncEveryHours", i.revision, i.last_error AS "lastError",
     i.last_ok_at AS "lastOkAt", i.blocked_until AS "blockedUntil", i.consecutive_failures AS failures,
     (SELECT count(*)::int FROM app.external_record r WHERE r.tenant_id = i.tenant_id AND r.installation_id = i.id) AS records
   FROM app.integration_installation i ORDER BY i.state = 'decommissioned', lower(i.label) LIMIT 100`);

export async function detail(tx: Tx, id: string) {
  const installation = await need<Record<string, unknown>>(tx, "SELECT id, label FROM app.integration_installation WHERE id = $1", [id]);
  return {
    installation,
    syncs: await rows(tx, `SELECT id, mode, target, state, pages, records, rejected, attempts, error, created_at AS "createdAt",
      finished_at AS "finishedAt" FROM app.integration_sync WHERE installation_id = $1 ORDER BY created_at DESC LIMIT 25`, [id]),
    records: await rows(tx, `SELECT external_id AS "externalId", name, email, phone, source_updated_at AS "sourceUpdatedAt",
      unmapped, mapping_version AS "mappingVersion", last_seen AS "lastSeen", missing_since AS "missingSince"
      FROM app.external_record WHERE installation_id = $1 ORDER BY last_seen DESC LIMIT 50`, [id]),
    webhooks: await rows(tx, `SELECT state, external_id AS "externalId", received_at AS "receivedAt" FROM app.integration_webhook
      WHERE installation_id = $1 ORDER BY received_at DESC LIMIT 25`, [id]),
    mappings: await rows(tx, `SELECT version, rules, state, proposed_by AS "proposedBy", decided_by AS "decidedBy",
      created_at AS "createdAt" FROM app.integration_mapping WHERE installation_id = $1 ORDER BY version DESC LIMIT 20`, [id]),
  };
}

export interface Config {
  label: string; account: string | null; credentialRef: string | null; webhookSecretRef: string | null; syncEveryHours: number | null;
}

function checkAccount(connector: string, account: string | null) {
  const m = providers[connector]?.manifest;
  if (!m) throw new Refused("installation: no such connector");
  if (m.host.startsWith(".") ? !hostOf(m, account) : account !== null) {
    throw new Refused(m.host.startsWith(".") ? "installation: give the account name, the part before " + m.host : "installation: this connector takes no account name");
  }
  return m;
}

export async function install(tx: Tx, connector: string, c: Config) {
  const m = checkAccount(connector, c.account);
  return need<{ id: string; state: string }>(tx,
    `INSERT INTO app.integration_installation (tenant_id, connector, version, label, account, credential_ref, webhook_secret_ref,
       sync_every_hours, created_by)
     VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, $7, ${me}) RETURNING id, state`,
    [connector, m.version, c.label, c.account, c.credentialRef, c.webhookSecretRef, c.syncEveryHours]);
}

export async function configure(tx: Tx, id: string, revision: number, c: Config) {
  const current = await need<{ connector: string }>(tx, "SELECT connector FROM app.integration_installation WHERE id = $1", [id]);
  checkAccount(current.connector, c.account);
  const done = await rows(tx,
    `UPDATE app.integration_installation SET label = $3, account = $4, credential_ref = $5, webhook_secret_ref = $6, sync_every_hours = $7
     WHERE id = $1 AND revision = $2 RETURNING id, state`,
    [id, revision, c.label, c.account, c.credentialRef, c.webhookSecretRef, c.syncEveryHours]);
  if (!done[0]) throw new Refused("installation: it changed since you looked; reload");
  return done[0];
}

/** validate: prove the connection again. suspend: stop all calls. decommission: stop for good and remove what was brought in. */
export async function transition(tx: Tx, id: string, action: "validate" | "suspend" | "decommission") {
  const state = { validate: "validating", suspend: "suspended", decommission: "decommissioned" }[action];
  if (action !== "validate") {
    await tx.query("UPDATE app.integration_sync SET state = 'cancelled' WHERE installation_id = $1 AND state IN ('queued', 'running')", [id]);
  }
  if (action === "decommission") await tx.query("DELETE FROM app.external_record WHERE installation_id = $1", [id]);
  return need(tx, "UPDATE app.integration_installation SET state = $2 WHERE id = $1 RETURNING id, state", [id, state]);
}

export const requestSync = (tx: Tx, id: string) => need(tx,
  `INSERT INTO app.integration_sync (tenant_id, installation_id, mode) VALUES (app.current_tenant(), $1, 'full')
   ON CONFLICT (tenant_id, installation_id, coalesce(target, '')) WHERE state IN ('queued', 'running') DO NOTHING RETURNING id`, [id])
  .catch((error) => {
    if (error instanceof Error && error.message.startsWith("no such")) throw new Refused("sync: one is already under way");
    throw error;
  });

export const cancelSync = (tx: Tx, id: string) =>
  need(tx, "UPDATE app.integration_sync SET state = 'cancelled' WHERE id = $1 AND state IN ('queued', 'running') RETURNING id", [id]);

export async function proposeMapping(tx: Tx, installationId: string, rules: unknown) {
  const faults = mappingFaults(rules);
  if (faults.length) throw new Refused(`mapping: ${faults.join("; ")}`);
  return need(tx, `INSERT INTO app.integration_mapping (tenant_id, installation_id, version, rules, proposed_by)
    VALUES (app.current_tenant(), $1, 0, $2, ${me}) RETURNING version, state`, [installationId, JSON.stringify(rules)]);
}

export async function decideMapping(tx: Tx, installationId: string, version: number, approve: boolean) {
  if (approve) {
    await tx.query("UPDATE app.integration_mapping SET state = 'retired' WHERE installation_id = $1 AND state = 'approved' AND version <> $2",
      [installationId, version]);
  }
  return need(tx, "UPDATE app.integration_mapping SET state = $3 WHERE installation_id = $1 AND version = $2 AND state = 'proposed' RETURNING version, state",
    [installationId, version, approve ? "approved" : "rejected"]);
}

/** For the worker's gauges, across workspaces: counts only. */
export const integrationStats = (maintenance: Tx) => rows<{ metric: string; label: string; n: number }>(maintenance,
  `SELECT 'installations' AS metric, state AS label, count(*)::int AS n FROM app.integration_installation GROUP BY state
   UNION ALL SELECT 'syncs_open', state, count(*)::int FROM app.integration_sync WHERE state IN ('queued', 'running') GROUP BY state
   UNION ALL SELECT 'syncs_failed_day', '', count(*)::int FROM app.integration_sync WHERE state = 'failed' AND finished_at > now() - interval '1 day'
   UNION ALL SELECT 'webhooks_waiting_seconds', '', coalesce(extract(epoch FROM now() - min(received_at))::int, 0)
     FROM app.integration_webhook WHERE state = 'received'`);
