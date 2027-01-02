// Provisioning requests and the worker that carries them out. Each attempt: claim, record what is about to be sent and
// commit, call the provider outside any transaction, then record what was observed. The database applies the effects.
import { publish } from "../../../libs/events/src/publish.ts";
import { effectOf } from "../domain/providers.ts";
import { afterFailure, categoryOf, type ResourceProvider } from "../domain/provisioning.ts";
import type { Deps, Tx } from "./store.ts";

const all = async <T>(tx: Tx, text: string, params?: unknown[]) => ((await tx.query(text, params)) as { rows: T[] }).rows;
const one = async <T>(tx: Tx, text: string, params?: unknown[]) => (await all<T>(tx, text, params))[0];
const made = async (tx: Tx, text: string, params: unknown[]) => (await one<{ v: string }>(tx, text, params))!.v;

// ---- what people ask for ------------------------------------------------------------------------------------------------
export const provision = (tx: Tx, key: string) => made(tx, "SELECT app.voice_provision($1) AS v", [key]);
export const setEnvironment = (tx: Tx, version: number, state: "active" | "suspended", reason: string | null) =>
  made(tx, "SELECT app.voice_environment_set($1, $2, $3) AS v", [version, state, reason]);
export const saveProviderConfig = (tx: Tx, c: { provider: string; region: string; credentialRef: string; expiresAt: string | null }) =>
  made(tx, "SELECT app.voice_provider_config_save($1, $2, $3, $4) AS v", [c.provider, c.region, c.credentialRef, c.expiresAt]);
export const setProviderConfig = (tx: Tx, id: string, version: number, state: "active" | "suspended" | "revoked") =>
  made(tx, "SELECT app.voice_provider_config_set($1, $2, $3) AS v", [id, version, state]);
export const requestResource = (tx: Tx, key: string, r: { type: string; ownership: string; configId: string; externalRef: string | null }) =>
  made(tx, "SELECT app.voice_resource_request($1, $2, $3, $4, $5) AS v", [key, r.type, r.ownership, r.configId, r.externalRef]);
export const setResource = (tx: Tx, id: string, version: number, state: "active" | "suspended") =>
  made(tx, "SELECT app.voice_resource_set($1, $2, $3) AS v", [id, version, state]);
export const requestOperation = (tx: Tx, key: string, kind: "check_provider" | "validate_resource" | "revoke_resource" | "deprovision",
  target: string | null) => made(tx, "SELECT app.voice_request($1, $2, $3) AS v", [key, kind, target]);
export const setOperation = (tx: Tx, id: string, action: "reconcile" | "abandon" | "cancel") =>
  made(tx, "SELECT app.voice_operation_set($1, $2) AS v", [id, action]);
export const admission = async (tx: Tx, direction: "inbound" | "outbound", provider: string) => {
  const { reasons } = (await one<{ reasons: string[] }>(tx, "SELECT app.voice_admission($1, $2) AS reasons", [direction, provider]))!;
  return { admitted: reasons.length === 0, reasons };
};

// ---- what people see ----------------------------------------------------------------------------------------------------
export const environment = async (tx: Tx) => (await one(tx, `SELECT id, state, state_version AS version,
  suspension_reason AS "suspensionReason", policy_version AS "policyVersion", created_at AS "createdAt", changed_at AS "changedAt"
  FROM app.voice_environment`)) ?? { state: "not_provisioned" };
/** Without the credential's name. */
export const providerConfigs = (tx: Tx) => all(tx, `SELECT id, provider, region, state, version, check_status AS "checkStatus",
  checked_at AS "checkedAt", credential_expires_at AS "credentialExpiresAt" FROM app.voice_provider_config ORDER BY provider, region`);
export const resources = (tx: Tx) => all(tx, `SELECT id, type, ownership, provider, region, external_ref AS "externalRef", state,
  version, validated_at AS "validatedAt", created_at AS "createdAt" FROM app.voice_resource ORDER BY created_at DESC LIMIT 200`);
export const operations = (tx: Tx) => all(tx, `SELECT id, kind, target, state, step, attempts, failure, correlation_id AS "correlationId",
  created_at AS "createdAt", progressed_at AS "progressedAt", completed_at AS "completedAt" FROM app.voice_provisioning
  ORDER BY created_at DESC LIMIT 100`);
export const operationSteps = (tx: Tx, id: string) => all(tx,
  "SELECT step, outcome, at FROM app.voice_provisioning_step WHERE operation_id = $1 ORDER BY seq", [id]);

// ---- the worker ---------------------------------------------------------------------------------------------------------
export interface Provisioner extends Deps {
  /** Only adapters that exist. Without one, an operation that needs the provider fails and says so. */
  providers: ReadonlyMap<string, ResourceProvider>;
  secrets(ref: string): Promise<string[]>;
  timeoutMs?: number;
}
interface Claimed {
  id: string; kind: string; target: string | null; correlation_id: string; attempts: number; sent: boolean;
  provider: string | null; region: string | null; type: string | null; external_ref: string | null; credential_ref: string | null;
  created_here: boolean;
}
interface End { state: string; failure?: string; externalRef?: string; seen?: string; delaySeconds?: number }

async function attempt(deps: Provisioner, op: Claimed, signal: AbortSignal): Promise<End> {
  if (op.kind === "environment" || op.kind === "deprovision") return { state: "succeeded" }; // the database checks the rest
  // a number or account the workspace brought, or the platform allocated, is forgotten here and left as it is there
  if (op.kind === "revoke_resource" && (!op.external_ref || !op.created_here)) return { state: "succeeded" };
  const provider = deps.providers.get(op.provider ?? "");
  // a resource the platform allocated has no workspace credential: nothing here can vouch for it
  if (!provider || !op.credential_ref) return { state: "failed", failure: provider ? "no_credential" : "no_adapter" };
  const secrets = await deps.secrets(op.credential_ref);
  if (secrets.length === 0) return { state: "failed", failure: "credential_missing" };
  const step = (name: string, outcome: "started" | "done" | "failed" | "unknown") =>
    deps.inTenant((tx) => tx.query("SELECT app.voice_step($1, $2, $3)", [op.id, name, outcome]));
  try {
    if (op.kind === "check_provider") return { state: "succeeded", seen: await provider.checkCredential(secrets, signal) };
    if (op.kind === "revoke_resource") {
      await step("release", "started");
      await provider.release(op.external_ref!, secrets, signal);
      if (await provider.inspect(op.external_ref!, secrets, signal) !== "absent") return { state: "reconciliation_required", failure: "still_present" };
      await step("release", "done");
      return { state: "succeeded" };
    }
    let ref = op.external_ref;
    if (!ref) {
      // an earlier attempt may have created it: look, and never create a second time on a guess
      if (op.sent) {
        ref = (await provider.find(op.id, secrets, signal))?.externalRef ?? null;
        if (!ref) return { state: "reconciliation_required", failure: "creation_unconfirmed" };
      } else {
        await step("create", "started");
        try {
          ref = (await provider.create({ idempotencyKey: op.id, type: op.type!, region: op.region! }, secrets, signal)).externalRef;
        } catch (error) {
          await step("create", effectOf(categoryOf(error, signal)) === "none" ? "failed" : "unknown");
          throw error;
        }
      }
      await step("create", "done");
    }
    const seen = await provider.inspect(ref, secrets, signal);
    return seen === "present" ? { state: "succeeded", externalRef: ref, seen }
      : { state: "failed", failure: "resource_absent", externalRef: ref, seen };
  } catch (error) {
    const category = categoryOf(error, signal);
    return afterFailure(category, op.attempts);
  }
}

/** Runs at most one due operation of one workspace. The transaction must carry no person. */
export async function provisionOne(deps: Provisioner): Promise<boolean> {
  const op = await deps.inTenant((tx) => one<Claimed>(tx, "SELECT * FROM app.voice_claim()"));
  if (!op) return false;
  const end = await attempt(deps, op, AbortSignal.timeout(deps.timeoutMs ?? 30_000));
  const result = await deps.inTenant((tx) => one<{ v: string }>(tx, "SELECT app.voice_finish($1, $2, $3, $4, $5, $6, $7) AS v",
    [op.id, op.attempts, end.state, end.failure ?? null, end.externalRef ?? null, end.seen ?? null, end.delaySeconds ?? 0]));
  deps.log("voice.provisioning_attempt", { kind: op.kind, result: result!.v, code: end.failure ?? "ok" });
  return true;
}

/** One workspace's provisioning changes, as events. */
export async function announceProvisioning(tx: Tx): Promise<number> {
  const changed = await all<{ subject: string; id: string; version: number; kind: string; state: string; correlation_id: string }>(tx,
    "SELECT * FROM app.voice_announce_provisioning()");
  for (const c of changed) {
    const environmentChange = c.subject === "environment";
    await publish(tx, { type: environmentChange ? "voice.environment_changed" : "voice.provisioning_changed", version: 1,
      aggregateType: environmentChange ? "voice_environment" : "voice_provisioning", aggregateId: c.id, aggregateVersion: c.version,
      correlationId: c.correlation_id, data: environmentChange ? { environmentId: c.id, state: c.state }
        : { operationId: c.id, kind: c.kind, state: c.state } });
  }
  return changed.length;
}

export const provisioningTenants = async (maintenance: Tx) => (await all<{ tenant_id: string }>(maintenance,
  `SELECT tenant_id FROM app.voice_provisioning WHERE (state = 'requested' AND next_attempt_at <= now())
     OR (state = 'running' AND lease_until < now()) OR (announced < state_version AND state IN ('succeeded', 'failed', 'reconciliation_required'))
   UNION SELECT tenant_id FROM app.voice_environment WHERE announced < state_version LIMIT 200`)).map((r) => r.tenant_id);

export const maintain = async (maintenance: Tx) => (await one<{ n: number }>(maintenance, "SELECT app.voice_maintain() AS n"))!.n;

/** Counts for metrics and alerts: no workspace, reference or person. */
export const provisioningStats = (maintenance: Tx, stuckMinutes = 30) => all<{ metric: string; label: string; n: number }>(maintenance,
  `SELECT 'environments' AS metric, state AS label, count(*)::int AS n FROM app.voice_environment GROUP BY state
   UNION ALL SELECT 'resources', state, count(*)::int FROM app.voice_resource GROUP BY state
   UNION ALL SELECT 'operations', state, count(*)::int FROM app.voice_provisioning GROUP BY state
   UNION ALL SELECT 'stuck', 'all', count(*)::int FROM app.voice_provisioning
     WHERE state IN ('requested', 'running') AND progressed_at < now() - make_interval(mins => $1)
   UNION ALL SELECT 'provider_configs', state, count(*)::int FROM app.voice_provider_config GROUP BY state`, [stuckMinutes]);
