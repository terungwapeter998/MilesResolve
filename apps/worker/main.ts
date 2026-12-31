// The background process: delivers events, erases expired content and inactive customers, reports backlog and identity counts.
import { setTimeout as sleep } from "node:timers/promises";
import { relayOnce } from "../../libs/events/src/relay.ts";
import { purgeByRetention } from "../../libs/retention/src/purge.ts";
import { assess, monitoring, sample } from "../../modules/evaluation/api/index.ts";
import { decisionStats } from "../../modules/policy/api/index.ts";
import { authorizationStats } from "../../modules/authorization/api/index.ts";
import { workflowStats } from "../../modules/workflow/api/index.ts";
import { expireCustomers, identityStats, tenantsWithRetention } from "../../modules/customer/api/index.ts";
import { purgeExpiredContent } from "../../modules/interaction/api/index.ts";
import { interpretationStats } from "../../modules/interpretation/api/index.ts";
import { knowledgeStats } from "../../modules/knowledge/api/index.ts";
import { withTenant } from "../../libs/tenant-context/src/with-tenant.ts";
import { adminServer, checkConfig, num, observability, pool, tokenMinter } from "../shared/runtime.ts";
import { fileSecrets } from "../shared/secrets.ts";
import { createActionRunner } from "./actions.ts";
import { createOperationRunner, createWorkflowRunner } from "./operations.ts";
import { createVerificationRunner } from "./verification.ts";
import { executionStats } from "../../modules/execution/api/index.ts";
import { observations, windowOf } from "../shared/quality.ts";
import { configuredProviders, createAiRunner } from "./ai.ts";
import { consumers } from "./consumers.ts";

checkConfig({ required: ["PGHOST", "PGDATABASE"], tokenKey: true, numbers: ["PGPORT", "MR_POOL_SIZE", "MR_POLL_MS", "MR_HOUSEKEEPING_MS"] });
const { metrics, log } = observability("worker");
const relayPool = pool("mr_relay"), appPool = pool("mr_app"), maintenance = pool("mr_maintenance");
const mintToken = tokenMinter();
const idle = num("MR_POLL_MS", 1000), housekeeping = num("MR_HOUSEKEEPING_MS", 60_000);
const stopping = new AbortController();
const admin = adminServer(metrics.render, () => relayPool.query("SELECT 1"));
process.on("SIGTERM", () => stopping.abort());
process.on("SIGINT", () => stopping.abort());

// Model calls take seconds, so they run beside event delivery, never inside it.
const providers = configuredProviders();
const contentPool = providers.size > 0 ? pool("mr_content") : undefined;
async function runAi() {
  if (!contentPool) return;
  const pass = createAiRunner({ appPool, contentPool, maintenance, mintToken, providers, log });
  while (!stopping.signal.aborted) {
    const done = await pass().catch((error) => {
      log("ai.run_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      return 0;
    });
    if (done === 0) await sleep(idle, undefined, { signal: stopping.signal }).catch(() => {});
  }
}

// Sending approved replies, only when a directory of destination secrets is configured.
async function runActions() {
  const dir = process.env.MR_ACTION_SECRETS_DIR;
  if (!dir) return;
  const pass = createActionRunner({ appPool, maintenance, mintToken, secrets: fileSecrets(dir), log });
  while (!stopping.signal.aborted) {
    const done = await pass().catch((error) => {
      log("action.run_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      return 0;
    });
    if (done === 0) await sleep(idle, undefined, { signal: stopping.signal }).catch(() => {});
  }
}

// Further actions are sent only with the same directory of destination secrets. Workflows move without it (a wait or an
// approval sends nothing) and stay still until an operator switches them on.
async function runOperations() {
  const dir = process.env.MR_ACTION_SECRETS_DIR;
  const send = dir ? createOperationRunner({ appPool, maintenance, mintToken, secrets: fileSecrets(dir), log }) : async () => 0;
  const advance = createWorkflowRunner({ appPool, maintenance, mintToken, log });
  const check = createVerificationRunner({ appPool, maintenance, mintToken, secrets: dir ? fileSecrets(dir) : undefined, log });
  const safely = (pass: () => Promise<number>, failed: string) => pass().catch((error) => {
    log(failed, { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
    return 0;
  });
  while (!stopping.signal.aborted) {
    const done = await safely(advance, "workflow.run_failed") + await safely(send, "operation.run_failed")
      + await safely(check, "operation.check_failed");
    if (done === 0) await sleep(idle, undefined, { signal: stopping.signal }).catch(() => {});
  }
}

// Production quality, hourly: only workspaces that have set monitoring up, judged by the thresholds they set, and sampled only
// where they switched it on. The gauge counts changed signals across workspaces; which ones is shown in the console.
let changedSignals = new Map<string, number>(), nextQuality = 0;
async function watchQuality() {
  if (Date.now() < nextQuality) return;
  const counts = new Map<string, number>();
  const { rows } = await maintenance.query("SELECT tenant_id FROM app.eval_monitoring");
  for (const { tenant_id: tenant } of rows) {
    try {
      await withTenant(appPool, mintToken(tenant), async (tx) => {
        const settings = await monitoring(tx);
        if (settings.windowDays === null) return;
        const seen = await observations(tx, ...windowOf(settings.windowDays));
        for (const s of await assess(tx, seen, settings)) {
          if (s.status !== "changed") continue;
          const kind = s.signal.split(":")[0]!; // categories are not labels
          counts.set(kind, (counts.get(kind) ?? 0) + 1);
        }
        const taken = await sample(tx, seen);
        if (taken > 0) log("quality.sampled", { count: taken });
      });
    } catch (error) { // one tenant's failure does not stop the others
      log("quality.failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
    }
  }
  changedSignals = counts;
  nextQuality = Date.now() + 3_600_000;
}

async function report() {
  const { rows } = await relayPool.query(
    `SELECT consumer, state, count(*)::int AS n, extract(epoch FROM now() - min(created_at))::int AS oldest
     FROM app.event_delivery WHERE state IN ('pending', 'parked') GROUP BY consumer, state`);
  metrics.clearGauges();
  for (const r of rows) {
    metrics.gauge("mr_backlog", { consumer: r.consumer, state: r.state }, r.n);
    metrics.gauge("mr_backlog_oldest_seconds", { consumer: r.consumer, state: r.state }, r.oldest);
  }
  // Queue depth and age for model work, from the task records themselves.
  const ai = await maintenance.query(`SELECT status, count(*)::int AS n, extract(epoch FROM now() - min(created_at))::int AS oldest
    FROM app.ai_task WHERE status IN ('queued', 'running') GROUP BY status`);
  for (const r of ai.rows) {
    metrics.gauge("mr_ai_tasks", { state: r.status }, r.n);
    metrics.gauge("mr_ai_oldest_seconds", { state: r.status }, r.oldest);
  }
  // How much of each operator spend limit is used this month. Workspaces are not labels, so their own budgets are not here.
  const limits = await maintenance.query(`SELECT l.scope, (coalesce(s.micros, 0)::float8 / l.monthly_micros) AS ratio FROM ai.spend_limit l
    LEFT JOIN ai.spend s ON s.scope = l.scope AND s.month = date_trunc('month', now())::date WHERE l.monthly_micros > 0`);
  for (const r of limits.rows) metrics.gauge("mr_ai_spend_limit_ratio", { scope: r.scope }, r.ratio);
  for (const s of await identityStats(maintenance)) metrics.gauge(`mr_identity_${s.metric}`, { kind: s.label }, s.value);
  for (const s of await interpretationStats(maintenance)) metrics.gauge("mr_interpretation", { kind: s.kind }, s.value);
  for (const s of await knowledgeStats(maintenance)) metrics.gauge("mr_knowledge", { kind: s.kind }, s.value);
  for (const [signal, count] of changedSignals) metrics.gauge("mr_ai_quality_changed", { signal }, count);
  // Every outcome is reported, so that one which stops occurring reads as zero and not as its last value.
  const policy = new Map((await decisionStats(maintenance)).map((s) => [`${s.metric}:${s.label}`, s.n]));
  const figure = (key: string) => policy.get(key) ?? 0;
  for (const outcome of ["APPROVED_BY_POLICY", "REJECTED_BY_POLICY", "CONDITIONALLY_ELIGIBLE", "REQUIRES_ADDITIONAL_EVIDENCE",
    "REQUIRES_HUMAN_REVIEW", "INDETERMINATE", "NOT_APPLICABLE", "POLICY_CONFLICT", "POLICY_UNAVAILABLE", "EVALUATION_ERROR"]) {
    metrics.gauge("mr_policy_decisions_last_hour", { outcome }, figure(`outcome:${outcome}`));
  }
  metrics.gauge("mr_policy_decisions_missing_facts_last_hour", {}, figure("missing:"));
  metrics.gauge("mr_policy_evaluation_ms", { stat: "p95" }, figure("ms_p95:"));
  metrics.gauge("mr_policy_evaluation_ms", { stat: "max" }, figure("ms_max:"));
  for (const state of ["published", "suspended", "retired", "platform_published", "platform_suspended", "platform_retired"]) {
    metrics.gauge("mr_policy_changes_last_hour", { state }, figure(`change:${state}`));
  }
  for (const kind of ["simulate", "impact", "replay"]) {
    metrics.gauge("mr_policy_simulations_last_hour", { kind }, figure(`simulation:${kind}`));
  }
  const authz = new Map((await authorizationStats(maintenance)).map((s) => [`${s.metric}:${s.label}`, s.n]));
  for (const outcome of ["PERMIT", "CONDITIONALLY_PERMITTED", "DENY", "REQUIRES_STEP_UP_AUTHENTICATION", "REQUIRES_HUMAN_APPROVAL",
    "REQUIRES_ADDITIONAL_EVIDENCE", "REQUIRES_SECOND_APPROVER", "REQUIRES_SEPARATION_OF_DUTIES", "INDETERMINATE", "POLICY_CONFLICT",
    "EXPIRED_AUTHORIZATION", "INVALID_CONTEXT"]) {
    metrics.gauge("mr_authz_decisions_last_hour", { outcome }, authz.get(`outcome:${outcome}`) ?? 0);
  }
  metrics.gauge("mr_authz_requests_pending", {}, authz.get("pending:") ?? 0);
  metrics.gauge("mr_authz_grants_issued_last_hour", {}, authz.get("issued:") ?? 0);
  metrics.gauge("mr_authz_grants_revoked_last_hour", {}, authz.get("revoked:") ?? 0);
  const flows = new Map((await workflowStats(maintenance)).map((s) => [`${s.metric}:${s.label}`, s.n]));
  for (const state of ["running", "waiting_action", "waiting_approval", "waiting_time", "waiting_decision", "waiting_signal",
    "waiting_task", "waiting_event", "waiting_branch", "waiting_parallel", "needs_attention"]) {
    metrics.gauge("mr_workflow_runs_open", { state }, flows.get(`open:${state}`) ?? 0);
  }
  metrics.gauge("mr_workflow_runs_suspended", {}, flows.get("suspended:") ?? 0);
  metrics.gauge("mr_workflow_runs_quarantined", {}, flows.get("quarantined:") ?? 0);
  metrics.gauge("mr_workflow_tasks_overdue", {}, flows.get("overdue_tasks:") ?? 0);
  const actions = new Map((await executionStats(maintenance)).map((s) => [`${s.metric}:${s.label}`, s.n]));
  for (const state of ["approved", "executing", "retrying", "accepted", "unknown"]) {
    metrics.gauge("mr_operations_open", { state }, actions.get(`open:${state}`) ?? 0);
  }
  metrics.gauge("mr_operations_contradicted", {}, actions.get("contradicted:") ?? 0);
  metrics.gauge("mr_operation_callbacks_waiting", {}, actions.get("callbacks_waiting:") ?? 0);
  metrics.gauge("mr_operation_destinations_paused", {}, actions.get("paused_destinations:") ?? 0);
}

async function expire() {
  for (const tenant of await tenantsWithRetention(maintenance)) {
    try {
      const erased = await withTenant(appPool, mintToken(tenant), (tx) => expireCustomers(tx));
      if (erased > 0) log("customer.expired", { count: erased });
    } catch (error) { // one tenant's failure does not stop the others
      log("customer.expiry_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
    }
  }
}

// Each job on its own: a failed sweep must not also silence the backlog figures that alerts are raised from.
async function housekeep() {
  const jobs = [expire, async () => { // expiry first, so that the same sweep erases the messages
    const erased = await purgeExpiredContent(maintenance);
    if (erased > 0) log("content.expired", { count: erased });
  }, async () => { // nothing until an operator sets a period
    for (const [name, count] of Object.entries(await purgeByRetention(maintenance))) log("retention.purged", { class: name, count });
  }, watchQuality, report];
  for (const job of jobs) {
    await job().catch((error) => log("worker.failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) }));
  }
}

log("process.started", { consumers: consumers.length, aiProviders: providers.size });
const ai = runAi();
const actions = runActions();
const operations = runOperations();
let nextHousekeeping = 0;
while (!stopping.signal.aborted) {
  let claimed = 0;
  try {
    claimed = (await relayOnce({ relayPool, appPool, mintToken, consumers, log })).claimed;
    if (Date.now() >= nextHousekeeping) {
      await housekeep();
      nextHousekeeping = Date.now() + housekeeping;
    }
  } catch (error) {
    log("worker.failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
  }
  if (claimed === 0) await sleep(idle, undefined, { signal: stopping.signal }).catch(() => {});
}
admin.close();
await ai;
await actions;
await operations;
await Promise.all([relayPool.end(), appPool.end(), maintenance.end(), contentPool?.end()]);
