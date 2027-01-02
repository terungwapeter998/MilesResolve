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
import { createSupportRunner } from "./support.ts";
import { supportStats } from "../../modules/support/api/index.ts";
import { createIntegrationRunner } from "./integration.ts";
import { createContinuityRunner } from "./continuity.ts";
import { createScanner } from "./scanner.ts";
import { createAnalyticsRunner } from "./analytics.ts";
import { statSync } from "node:fs";
import { createHeartbeats } from "../shared/telemetry.ts";
import { certificateExpiry } from "../shared/certificates.ts";
import { createRecoveryGate, reliabilityStats } from "../../modules/reliability/api/index.ts";
import { checkDatabase, checkHost, DATABASE_FACTS, governanceStats } from "../../modules/governance/api/index.ts";
import { commercialStats } from "../../modules/commercial/api/index.ts";
import { createCommercialRunner } from "./commercial.ts";
import { developerStats } from "../../modules/developer/api/index.ts";
import { createDeveloperRunner } from "./developer.ts";
import { analyticsStats, purgeFacts, purgeReportRuns } from "../../modules/analytics/api/index.ts";
import { continuityStats, purgeChatReplies } from "../../modules/continuity/api/index.ts";
import { integrationStats } from "../../modules/integration/api/index.ts";
import { configurationStats } from "../../modules/configuration/api/index.ts";
import { announce, announceProvisioning, maintain as maintainVoice, provisionOne, provisioningStats, provisioningTenants,
  sweep as sweepVoice, unannouncedTenants, voiceStats, callingTenants, dispatchCall, tendCalls, twilioCarrier, twilioCredential,
  twilioResources } from "../../modules/voice/api/index.ts";

checkConfig({ required: ["PGHOST", "PGDATABASE"], tokenKey: true, numbers: ["PGPORT", "MR_POOL_SIZE", "MR_POLL_MS", "MR_HOUSEKEEPING_MS"] });
const { metrics, log } = observability("worker");
const relayPool = pool("mr_relay"), appPool = pool("mr_app"), maintenance = pool("mr_maintenance");
const mintToken = tokenMinter();
const idle = num("MR_POLL_MS", 1000), housekeeping = num("MR_HOUSEKEEPING_MS", 60_000);
const stopping = new AbortController();
const beats = createHeartbeats();
// after a restore, nothing leaves and nothing is deleted until an operator has reconciled (Phase 27)
const held = createRecoveryGate(maintenance, { onError: () => log("recovery.gate_failed") });
const admin = adminServer(() => metrics.render() + beats.render(),
  () => maintenance.query("SELECT 1 FROM platform.recovery_hold LIMIT 1"), // the database answers and has this schema
  beats.stalled);
process.on("SIGTERM", () => stopping.abort());
process.on("SIGINT", () => stopping.abort());

// Model calls take seconds, so they run beside event delivery, never inside it.
const providers = configuredProviders();
const contentPool = providers.size > 0 ? pool("mr_content") : undefined;
async function runAi() {
  if (!contentPool) return;
  const pass = createAiRunner({ appPool, contentPool, maintenance, mintToken, providers, log });
  beats.register("ai", 900_000);
  while (!stopping.signal.aborted) {
    beats.beat("ai");
    const done = await (await held() ? Promise.resolve(0) : pass(() => beats.beat("ai"), stopping.signal)).catch((error) => {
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
  beats.register("replies", 600_000);
  while (!stopping.signal.aborted) {
    beats.beat("replies");
    const done = await (await held() ? Promise.resolve(0) : pass()).catch((error) => {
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
  beats.register("operations", 600_000);
  while (!stopping.signal.aborted) {
    beats.beat("operations");
    const done = await held() ? 0 : await safely(advance, "workflow.run_failed") + await safely(send, "operation.run_failed")
      + await safely(check, "operation.check_failed");
    if (done === 0) await sleep(idle, undefined, { signal: stopping.signal }).catch(() => {});
  }
}

// Support intake and service-level sweep. Minute-level targets do not need sub-second polling.
async function runSupport() {
  const pass = createSupportRunner({ appPool, maintenance, mintToken, log });
  beats.register("support", 600_000);
  while (!stopping.signal.aborted) {
    beats.beat("support");
    const done = await pass().catch((error) => {
      log("support.run_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      return 0;
    });
    if (done === 0) await sleep(Math.max(idle, 5000), undefined, { signal: stopping.signal }).catch(() => {});
  }
}

// Rebuilds the analytical facts of workspaces that turned measurement on.
async function runAnalytics() {
  const pass = createAnalyticsRunner({ appPool, maintenance, mintToken, log });
  while (!stopping.signal.aborted) {
    const done = await pass().catch((error) => {
      log("analytics.run_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      return 0;
    });
    if (done === 0) await sleep(Math.max(idle, 30_000), undefined, { signal: stopping.signal }).catch(() => {});
  }
}

// Places arrived messages into conversations, after identity resolution has had a minute with them.
async function runContinuity() {
  const pass = createContinuityRunner({ appPool, maintenance, mintToken, log });
  while (!stopping.signal.aborted) {
    const done = await pass().catch((error) => {
      log("continuity.run_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      return 0;
    });
    if (done === 0) await sleep(Math.max(idle, 5000), undefined, { signal: stopping.signal }).catch(() => {});
  }
}

// Calls (MR-VCE Phase 3). Dialling is held after a restore; hanging up and asking are not. Nothing is dialled without
// MR_VOICE_PUBLIC_URL, because the carrier could not report back.
async function runVoiceCalls() {
  const secrets = process.env.MR_VOICE_SECRETS_DIR ? fileSecrets(process.env.MR_VOICE_SECRETS_DIR) : async () => [];
  const carrier = (provider: string, found: string[]) => {
    const credential = provider === "twilio" ? twilioCredential(found[0]) : null;
    return credential ? twilioCarrier(credential) : null;
  };
  beats.register("voice-calls", 600_000);
  while (!stopping.signal.aborted) {
    beats.beat("voice-calls");
    let done = 0;
    try {
      const dialling = !await held();
      for (const tenant of await callingTenants(maintenance)) {
        const inTenant = <T>(work: Parameters<typeof withTenant<T>>[2]) => withTenant(appPool, mintToken(tenant), work);
        const deps = { inTenant, log, carrier, secrets, mediaUrl: process.env.MR_VOICE_MEDIA_URL || undefined,
          publicUrl: process.env.MR_VOICE_PUBLIC_URL?.replace(/\/+$/, "") || undefined };
        if (dialling && await dispatchCall(deps)) done++;
        await tendCalls(deps);
      }
    } catch (error) {
      log("voice.calls_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
    }
    // someone is waiting for a call to start, so this looks again sooner than other work
    if (done === 0) await sleep(Math.max(idle, 2000), undefined, { signal: stopping.signal }).catch(() => {});
  }
}

// Voice provisioning. The simulator is never wired in here. Held after a restore, because it creates and releases things
// outside.
async function runVoiceProvisioning() {
  const secrets = process.env.MR_VOICE_SECRETS_DIR ? fileSecrets(process.env.MR_VOICE_SECRETS_DIR) : async () => [];
  beats.register("voice", 600_000);
  while (!stopping.signal.aborted) {
    beats.beat("voice");
    let done = 0;
    try {
      if (!await held()) {
        for (const tenant of await provisioningTenants(maintenance)) {
          const inTenant = <T>(work: Parameters<typeof withTenant<T>>[2]) => withTenant(appPool, mintToken(tenant), work);
          if (await provisionOne({ inTenant, log, providers: new Map([["twilio", twilioResources()]]), secrets })) done++;
          await inTenant((tx) => announceProvisioning(tx));
        }
      }
    } catch (error) {
      log("voice.provisioning_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
    }
    if (done === 0) await sleep(Math.max(idle, 5000), undefined, { signal: stopping.signal }).catch(() => {});
  }
}

// Subscriptions, periods, invoices and payment checks (Phase 28). Held after a restore like everything that sends.
async function runCommercial() {
  const pass = createCommercialRunner({ maintenance, appPool, mintToken, noticeUrl: process.env.MR_NOTICE_URL, secretsDir: process.env.MR_PAYMENT_SECRETS_DIR,
    returnUrl: process.env.MR_PUBLIC_URL ?? "http://localhost:8081", log });
  beats.register("commercial", 900_000);
  while (!stopping.signal.aborted) {
    beats.beat("commercial");
    const done = await (await held() ? Promise.resolve(0) : pass()).catch((error) => {
      log("commercial.run_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      return 0;
    });
    if (done === 0) await sleep(Math.max(idle, 5000), undefined, { signal: stopping.signal }).catch(() => {});
  }
}

// Webhooks to addresses workspaces registered (Phase 29). Held after a restore like everything that sends.
async function runDeveloper() {
  const pass = createDeveloperRunner({ maintenance, keyFile: process.env.MR_WEBHOOK_KEY_FILE || undefined, log });
  beats.register("webhooks", 600_000);
  while (!stopping.signal.aborted) {
    beats.beat("webhooks");
    const done = await (await held() ? Promise.resolve(0) : pass()).catch((error) => {
      log("webhook.run_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      return 0;
    });
    if (done === 0) await sleep(Math.max(idle, 2000), undefined, { signal: stopping.signal }).catch(() => {});
  }
}

// Chat files, only when a scanner is configured.
async function runScanner() {
  const command = process.env.MR_SCAN_COMMAND;
  if (!command) return;
  const pass = createScanner({ appPool, maintenance, mintToken, command, log });
  while (!stopping.signal.aborted) {
    const done = await pass().catch((error) => {
      log("attachment.scan_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      return 0;
    });
    if (done === 0) await sleep(Math.max(idle, 5000), undefined, { signal: stopping.signal }).catch(() => {});
  }
}

// Connectors, only when a directory of their credentials is configured. Its own directory: the intake never sees these.
async function runIntegrations() {
  const dir = process.env.MR_CONNECTOR_SECRETS_DIR;
  if (!dir) return;
  const pass = createIntegrationRunner({ appPool, maintenance, mintToken, secrets: fileSecrets(dir), log });
  beats.register("connectors", 900_000);
  while (!stopping.signal.aborted) {
    beats.beat("connectors");
    const done = await (await held() ? Promise.resolve(0) : pass()).catch((error) => {
      log("integration.run_failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) });
      return 0;
    });
    if (done === 0) await sleep(Math.max(idle, 5000), undefined, { signal: stopping.signal }).catch(() => {});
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
  for (const s of await supportStats(maintenance)) metrics.gauge(`mr_support_${s.metric}`, {}, s.n);
  for (const s of await continuityStats(maintenance)) metrics.gauge(`mr_continuity_${s.metric}`, {}, s.n);
  for (const f of await governanceStats(maintenance)) metrics.gauge("mr_governance_findings", { finding: f.finding }, f.n);
  for (const c of certificateExpiry(process.env.MR_WATCH_CERTS)) metrics.gauge("mr_certificate_expiry_seconds", { file: c.file }, c.seconds);
  for (const s of await reliabilityStats(maintenance)) {
    metrics.gauge(`mr_${s.metric}`, s.label ? { [s.metric === "incidents_open" ? "severity" : "kind"]: s.label } : {}, s.n);
  }
  // what this process can see of its own secrets and connection
  const [facts] = (await maintenance.query(DATABASE_FACTS)).rows as { ssl: boolean | null; passwords: string }[];
  for (const c of [...checkHost({ env: process.env, platform: process.platform,
    file: (path) => { try { const s = statSync(path); return { size: s.size, mode: s.mode }; } catch { return undefined; } } }),
  ...checkDatabase(facts!, process.env.PGHOST)]) {
    metrics.gauge("mr_security_check_failing", { check: c.check }, c.outcome === "failed" ? 1 : 0);
  }
  for (const s of await commercialStats(maintenance)) metrics.gauge("mr_commercial", { kind: s.metric }, s.n);
  const hooks = await developerStats(maintenance);
  metrics.gauge("mr_webhooks", { kind: "overdue" }, hooks.due);
  metrics.gauge("mr_webhooks", { kind: "exhausted_last_day" }, hooks.exhausted);
  for (const s of await voiceStats(maintenance)) metrics.gauge("mr_voice_sessions", { direction: s.direction, state: s.state }, s.n);
  for (const s of await provisioningStats(maintenance, num("MR_VOICE_STUCK_MINUTES", 30))) {
    metrics.gauge(`mr_voice_${s.metric}`, { state: s.label }, s.n);
  }
  const analytical = new Map((await analyticsStats(maintenance)).map((s) => [s.status, s.n]));
  for (const status of ["ok", "failed", "discrepancy"]) metrics.gauge("mr_analytics_sources", { status }, analytical.get(status) ?? 0);
  for (const s of await integrationStats(maintenance)) metrics.gauge(`mr_integration_${s.metric}`, s.label ? { state: s.label } : {}, s.n);
  const configured = new Map((await configurationStats(maintenance)).map((s) => [`${s.metric}:${s.label}`, s.n]));
  for (const state of ["draft", "submitted", "withdrawn"]) metrics.gauge("mr_config_versions", { state }, configured.get(`versions:${state}`) ?? 0);
  for (const environment of ["testing", "staging", "production"]) {
    for (const action of ["publish", "rollback", "suspend"]) {
      metrics.gauge("mr_config_deployments_last_hour", { environment, action }, configured.get(`deployments_last_hour:${environment}:${action}`) ?? 0);
    }
  }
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
  // under a recovery hold only the figures are reported: holds placed since the backup may be missing, so nothing is removed
  if (await held()) {
    log("worker.held");
    await report().catch((error) => log("worker.failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) }));
    return;
  }
  const jobs = [expire, async () => { // expiry first, so that the same sweep erases the messages
    const erased = await purgeExpiredContent(maintenance);
    if (erased > 0) log("content.expired", { count: erased });
  }, async () => { // nothing until an operator sets a period
    for (const [name, count] of Object.entries(await purgeByRetention(maintenance))) log("retention.purged", { class: name, count });
  }, async () => {
    const removed = await purgeChatReplies(maintenance);
    if (removed > 0) log("retention.purged", { class: "chat_replies", count: removed });
  }, async () => {
    const removed = await purgeFacts(maintenance);
    if (removed > 0) log("retention.purged", { class: "analytics_facts", count: removed });
    const old = await purgeReportRuns(maintenance);
    if (old > 0) log("retention.purged", { class: "analytics_report_runs", count: old });
  }, async () => { // quiet calls become unknown, and numbers past their time are removed
    const unknown = await sweepVoice(maintenance);
    if (unknown > 0) log("voice.sessions_unknown", { count: unknown });
  }, async () => {
    for (const tenant of await unannouncedTenants(maintenance)) await withTenant(appPool, mintToken(tenant), (tx) => announce(tx));
  }, async () => {
    const changed = await maintainVoice(maintenance);
    if (changed > 0) log("voice.provisioning_maintained", { count: changed });
  }, watchQuality, report];
  for (const job of jobs) {
    await job().catch((error) => log("worker.failed", { code: String((error as { code?: unknown }).code ?? "error").slice(0, 20) }));
  }
}

log("process.started", { consumers: consumers.length, aiProviders: providers.size });
const ai = runAi();
const actions = runActions();
const operations = runOperations();
const support = runSupport();
const integrations = runIntegrations();
const continuity = runContinuity();
const scanner = runScanner();
const analytics = runAnalytics();
const commercial = runCommercial();
const voiceProvisioning = runVoiceProvisioning();
const voiceCalls = runVoiceCalls();
const webhooks = runDeveloper();
let nextHousekeeping = 0;
beats.register("events", 600_000);
// An await that never returns cannot be interrupted, and Docker restarts only what exits. Leases and states make redo safe.
const watchdog = setInterval(() => {
  const stuck = beats.stalled();
  if (stuck.length === 0) return;
  log("worker.failed", { code: "loop_stalled", loop: stuck.join(",") });
  process.exit(1);
}, 60_000);
watchdog.unref();
while (!stopping.signal.aborted) {
  beats.beat("events");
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
await support;
await integrations;
await continuity;
await scanner;
await analytics;
await commercial;
await voiceProvisioning;
await voiceCalls;
await webhooks;
await Promise.all([relayPool.end(), appPool.end(), maintenance.end(), contentPool?.end()]);
