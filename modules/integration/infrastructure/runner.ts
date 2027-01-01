// The connector runtime: proves new installations, fetches pages from a checkpoint and applies webhook hints. A claim is
// committed before any call, so no transaction is held across the network, and a crash leaves a lease that runs out.
// Every call is a read, so doing one twice does no harm.
import { publish } from "../../../libs/events/src/publish.ts";
import { exchange, type Answer, type Exchange } from "../../../libs/transport/src/https.ts";
import { hostOf } from "../domain/connector.ts";
import { providers, type Provider } from "../domain/providers.ts";
import { backoffSeconds, faultOf, mapRecord, MAX_ATTEMPTS, retryable, type Fault } from "../domain/records.ts";
import { rows, type Tx } from "./store.ts";

export interface RunnerDeps {
  inTenant<T>(work: (tx: Tx) => Promise<T>): Promise<T>;
  secrets(ref: string): Promise<string[]>;
  send?(request: Exchange): Promise<Answer>;
  log(name: string, fields: Record<string, string | number>): void;
}

const LEASE = "5 minutes";
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_PAGES = 1000;

interface Target { id: string; connector: string; account: string | null; credentialRef: string; state: string }
const TARGET = `i.id, i.connector, i.account, i.credential_ref AS "credentialRef", i.state`;
// only approved versions are called: withdrawing one in the registry stops everything
const APPROVED = `EXISTS (SELECT 1 FROM integration.connector c WHERE c.connector = i.connector AND c.version = i.version AND c.state = 'approved')`;

async function call(deps: RunnerDeps, target: Target, path: (p: Provider) => string) {
  const provider = providers[target.connector];
  const host = provider && hostOf(provider.manifest, target.account);
  const token = (await deps.secrets(target.credentialRef).catch(() => []))[0];
  if (!provider || !host || !token) return { provider, fault: "no_credential" as Fault, body: undefined, headers: {} as Record<string, string> };
  const answer = await (deps.send ?? exchange)({ method: "GET", url: `https://${host}${path(provider)}`, headers: provider.headers(token),
    timeoutMs: 20_000, readLimit: MAX_BYTES });
  const headers = "headers" in answer ? answer.headers : {};
  let fault = faultOf(answer), body: unknown;
  if (!fault) {
    try {
      body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode((answer as { body?: Uint8Array }).body));
    } catch {
      fault = "invalid_response"; // cut off, too long or not JSON: it establishes nothing
    }
  }
  return { provider, fault, body, headers };
}

/** What a call's outcome says about the installation's health. */
async function health(tx: Tx, id: string, fault: Fault | null, retryAfter?: string) {
  if (!fault || fault === "not_found") {
    await tx.query(`UPDATE app.integration_installation SET consecutive_failures = 0, blocked_until = NULL, last_error = NULL,
      last_ok_at = now(), state = CASE WHEN state IN ('validating', 'degraded') THEN 'active' ELSE state END
      WHERE id = $1 AND state IN ('validating', 'active', 'degraded')`, [id]);
    return;
  }
  const lost = fault === "authentication" || fault === "permission";
  const wait = fault === "rate_limited" ? backoffSeconds(1, retryAfter) : 0;
  await tx.query(`UPDATE app.integration_installation SET consecutive_failures = consecutive_failures + 1, last_error = $2,
      blocked_until = CASE WHEN $3 > 0 THEN now() + make_interval(secs => $3)
                           WHEN consecutive_failures >= 4 THEN now() + interval '5 minutes' ELSE blocked_until END,
      state = CASE WHEN $4 THEN 'reauthentication_required'
                   WHEN state = 'validating' AND (NOT $5 OR consecutive_failures >= 4) THEN 'failed'
                   WHEN state = 'active' AND consecutive_failures >= 4 THEN 'degraded' ELSE state END
    WHERE id = $1 AND state IN ('validating', 'active', 'degraded')`, [id, fault, wait, lost, retryable(fault)]);
}

async function validate(deps: RunnerDeps) {
  const target = await deps.inTenant(async (tx) => (await rows<Target>(tx,
    `UPDATE app.integration_installation i SET blocked_until = now() + interval '${LEASE}'
     WHERE i.id = (SELECT i.id FROM app.integration_installation i WHERE i.state = 'validating' AND ${APPROVED}
                     AND (i.blocked_until IS NULL OR i.blocked_until <= now()) ORDER BY i.created_at LIMIT 1 FOR UPDATE SKIP LOCKED)
     RETURNING ${TARGET}`))[0]);
  if (!target) return 0;
  const { fault, headers } = await call(deps, target, (p) => p.listPath(null));
  await deps.inTenant(async (tx) => {
    // the lease is given back; a failure sets its own wait below
    await tx.query("UPDATE app.integration_installation SET blocked_until = $2 WHERE id = $1 AND state = 'validating'",
      [target.id, fault && retryable(fault) ? new Date(Date.now() + backoffSeconds(1, headers["retry-after"]) * 1000).toISOString() : null]);
    // an address that answers 404 to the list has not proved anything
    await health(tx, target.id, fault === "not_found" ? "invalid_response" : fault, headers["retry-after"]);
  });
  deps.log("integration.validate", { connector: target.connector, outcome: fault ?? "ok" });
  return 1;
}

async function queueDue(tx: Tx) {
  await tx.query(`INSERT INTO app.integration_sync (tenant_id, installation_id, mode)
    SELECT i.tenant_id, i.id, 'full' FROM app.integration_installation i
    WHERE i.state IN ('active', 'degraded') AND i.sync_every_hours IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM app.integration_sync s WHERE s.tenant_id = i.tenant_id AND s.installation_id = i.id AND s.mode = 'full'
                        AND (s.state IN ('queued', 'running') OR s.created_at > now() - make_interval(hours => i.sync_every_hours)))
    ON CONFLICT DO NOTHING`);
}

/** A webhook is a hint that something changed: the record is then asked for, so order and repetition do not matter. */
async function applyWebhooks(tx: Tx) {
  const waiting = await rows<{ installationId: string; digest: string; externalId: string | null; state: string }>(tx,
    `SELECT w.installation_id AS "installationId", w.digest, w.external_id AS "externalId", i.state
     FROM app.integration_webhook w JOIN app.integration_installation i ON i.tenant_id = w.tenant_id AND i.id = w.installation_id
     WHERE w.state = 'received' ORDER BY w.received_at LIMIT 100 FOR UPDATE OF w SKIP LOCKED`);
  for (const w of waiting) {
    const follow = w.externalId !== null && (w.state === "active" || w.state === "degraded");
    if (follow) {
      // a fetch already waiting for this record will see the change too; one already running may not, so it waits its turn
      const busy = (await rows(tx, "SELECT 1 FROM app.integration_sync WHERE installation_id = $1 AND target = $2 AND state = 'running'",
        [w.installationId, w.externalId])).length > 0;
      if (busy) continue;
      await tx.query(`INSERT INTO app.integration_sync (tenant_id, installation_id, mode, target)
        VALUES (app.current_tenant(), $1, 'one', $2) ON CONFLICT DO NOTHING`, [w.installationId, w.externalId]);
    }
    await tx.query("UPDATE app.integration_webhook SET state = $3 WHERE installation_id = $1 AND digest = $2",
      [w.installationId, w.digest, follow ? "applied" : "ignored"]);
  }
  return waiting.length;
}

async function store(tx: Tx, target: Target, records: unknown[]) {
  const live = (await rows<{ version: number; rules: Parameters<typeof mapRecord>[1] }>(tx,
    "SELECT version, rules FROM app.integration_mapping WHERE installation_id = $1 AND state = 'approved'", [target.id]))[0];
  const rules = live?.rules ?? providers[target.connector]!.manifest.mapping;
  let taken = 0, rejected = 0;
  for (const record of records) {
    const m = mapRecord(record, rules);
    if (!m) { rejected++; continue; }
    const before = (await rows<{ sha: string; missing: boolean }>(tx,
      "SELECT content_sha256 AS sha, missing_since IS NOT NULL AS missing FROM app.external_record WHERE installation_id = $1 AND external_id = $2",
      [target.id, m.externalId]))[0];
    await tx.query(`INSERT INTO app.external_record (tenant_id, installation_id, external_id, name, email, phone, source_updated_at,
        unmapped, content_sha256, mapping_version)
      VALUES (app.current_tenant(), $1, $2, $3, $4, $5, $6, $7, $8, $9)
      ON CONFLICT (tenant_id, installation_id, external_id) DO UPDATE SET name = excluded.name, email = excluded.email,
        phone = excluded.phone, source_updated_at = excluded.source_updated_at, unmapped = excluded.unmapped,
        content_sha256 = excluded.content_sha256, mapping_version = excluded.mapping_version, last_seen = now(), missing_since = NULL`,
      [target.id, m.externalId, m.name, m.email, m.phone, m.updatedAt, m.unmapped, m.sha256, live?.version ?? 0]);
    taken++;
    if (before?.sha !== m.sha256 || before.missing) {
      await changed(tx, target, m.externalId, before ? "updated" : "created");
    }
  }
  return { taken, rejected };
}

const changed = (tx: Tx, target: Target, externalId: string, change: "created" | "updated" | "missing") => publish(tx, {
  type: "integration.record_changed", version: 1, aggregateType: "integration_installation", aggregateId: target.id,
  correlationId: target.id, data: { installationId: target.id, connector: target.connector, externalId, change },
});

interface Job extends Target { syncId: string; mode: "full" | "one"; target: string | null; cursor: string | null; pages: number;
  attempts: number; createdAt: string }

async function step(deps: RunnerDeps) {
  const job = await deps.inTenant(async (tx) => (await rows<Job>(tx,
    `UPDATE app.integration_sync s SET state = 'running', claimed_at = now(), next_at = now() + interval '${LEASE}'
     FROM app.integration_installation i
     WHERE i.tenant_id = s.tenant_id AND i.id = s.installation_id AND s.id = (
       SELECT x.id FROM app.integration_sync x JOIN app.integration_installation i ON i.tenant_id = x.tenant_id AND i.id = x.installation_id
       WHERE x.state IN ('queued', 'running') AND x.next_at <= now() AND i.state IN ('active', 'degraded') AND ${APPROVED}
         AND (i.blocked_until IS NULL OR i.blocked_until <= now())
       ORDER BY x.next_at LIMIT 1 FOR UPDATE OF x SKIP LOCKED)
     RETURNING ${TARGET}, s.id AS "syncId", s.mode, s.target, s.cursor, s.pages, s.attempts, s.created_at::text AS "createdAt"`))[0]);
  if (!job) return 0;
  const { provider, fault, body, headers } = await call(deps, job,
    (p) => (job.mode === "one" ? p.getPath(job.target!) : p.listPath(job.cursor)));

  await deps.inTenant(async (tx) => {
    // cancelled or taken over while the call was out: its answer is dropped
    const held = await rows(tx, "SELECT 1 FROM app.integration_sync WHERE id = $1 AND state = 'running' AND pages = $2 FOR UPDATE",
      [job.syncId, job.pages]);
    if (!held.length) return;
    let problem = fault, page = null;
    if (!problem && job.mode === "full") {
      page = provider!.page(body, headers);
      if (!page || (page.next !== null && page.next === job.cursor)) problem = "invalid_response";
    }
    await health(tx, job.id, problem, headers["retry-after"]);
    if (problem === "not_found" && job.mode === "one") {
      const gone = await rows(tx, `UPDATE app.external_record SET missing_since = now()
        WHERE installation_id = $1 AND external_id = $2 AND missing_since IS NULL RETURNING external_id`, [job.id, job.target]);
      if (gone.length) await changed(tx, job, job.target!, "missing");
      await tx.query("UPDATE app.integration_sync SET state = 'done', pages = 1 WHERE id = $1", [job.syncId]);
      return;
    }
    if (problem) {
      const again = (retryable(problem) && job.attempts + 1 < MAX_ATTEMPTS);
      await tx.query(`UPDATE app.integration_sync SET state = $2, attempts = attempts + 1, error = $3,
          next_at = now() + make_interval(secs => $4) WHERE id = $1`,
        [job.syncId, again ? "queued" : "failed", problem, again ? backoffSeconds(job.attempts + 1, headers["retry-after"]) : 0]);
      return;
    }
    const records = job.mode === "one" ? [provider!.one(body)] : page!.records;
    const { taken, rejected } = await store(tx, job, records);
    const next = job.mode === "full" ? page!.next : null;
    const tooLong = next !== null && job.pages + 1 >= MAX_PAGES;
    await tx.query(`UPDATE app.integration_sync SET state = $2, cursor = $3, pages = pages + 1, records = records + $4,
        rejected = rejected + $5, attempts = 0, error = $6, next_at = now() WHERE id = $1`,
      [job.syncId, tooLong ? "failed" : next === null ? "done" : "queued", next, taken, rejected, tooLong ? "too_many_pages" : null]);
    // Only a full listing that reached its end, with nothing unreadable, shows that a record is no longer there.
    if (job.mode === "full" && next === null) {
      const clean = (await rows<{ rejected: number }>(tx, "SELECT rejected FROM app.integration_sync WHERE id = $1", [job.syncId]))[0]!.rejected === 0;
      if (clean) {
        const gone = await rows<{ id: string }>(tx, `UPDATE app.external_record SET missing_since = now()
          WHERE installation_id = $1 AND last_seen < $2::timestamptz AND missing_since IS NULL RETURNING external_id AS id`, [job.id, job.createdAt]);
        for (const g of gone) await changed(tx, job, g.id, "missing");
      }
    }
  });
  deps.log("integration.sync", { connector: job.connector, outcome: fault ?? "ok" });
  return 1;
}

/** One pass for one workspace. Returns how much was done, so that the caller knows whether to wait. */
export async function runIntegration(deps: RunnerDeps): Promise<number> {
  let done = await deps.inTenant(applyWebhooks);
  await deps.inTenant(queueDue);
  // what a provider stopped returning is kept for thirty days, then removed
  await deps.inTenant((tx) => tx.query("DELETE FROM app.external_record WHERE missing_since < now() - interval '30 days'"));
  done += await validate(deps);
  done += await step(deps);
  return done;
}

/** Workspaces with something to do, found by the login that sees every workspace but changes nothing. */
export const integrationWorkspaces = (maintenance: Tx) => rows<{ tenant: string }>(maintenance,
  `SELECT tenant_id AS tenant FROM app.integration_installation WHERE state = 'validating' AND (blocked_until IS NULL OR blocked_until <= now())
   UNION SELECT tenant_id FROM app.integration_sync WHERE state IN ('queued', 'running') AND next_at <= now()
   UNION SELECT tenant_id FROM app.integration_webhook WHERE state = 'received'
   UNION SELECT tenant_id FROM app.integration_installation WHERE state IN ('active', 'degraded') AND sync_every_hours IS NOT NULL
     AND (last_ok_at IS NULL OR last_ok_at <= now() - make_interval(hours => sync_every_hours))`);
