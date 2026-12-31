// Sends approved actions (claim and commit, send, record) and moves workflow runs. The host connects the modules.
import { workflowStepTally } from "../../modules/approval/api/index.ts";
import { claimOperation, classify, deliver, finishOperation, operationForStep, requestOperation, sweepOperations,
  type Delivery, type Sent } from "../../modules/execution/api/index.ts";
import { signWebhook } from "../../modules/interaction/api/index.ts";
import { applyMove, lockRun, next, openRuns, recordFault, waitFacts } from "../../modules/workflow/api/index.ts";
import { withTenant, type Pool } from "../../libs/tenant-context/src/with-tenant.ts";

export interface OperationDeps {
  appPool: Pool;
  maintenance: { query(text: string): Promise<{ rows: unknown[] }> };
  mintToken: (tenantId: string) => string;
  log: (event: string, fields?: Record<string, string | number>) => void;
}
type Work<T> = Parameters<typeof withTenant<T>>[2];
const code = (error: unknown) => String((error as { code?: unknown }).code ?? "error").slice(0, 20);

async function eachTenant(deps: OperationDeps, sql: string, work: (tenant: string) => Promise<number>, failed: string) {
  const { rows } = await deps.maintenance.query(sql);
  let done = 0;
  for (const r of rows as { tenant_id: string }[]) {
    try {
      done += await work(r.tenant_id);
    } catch (error) { // one workspace's failure does not stop the others
      deps.log(failed, { code: code(error) });
    }
  }
  return done;
}

export function createOperationRunner(deps: OperationDeps & {
  secrets: (ref: string) => Promise<string[]>; send?: (d: Delivery) => Promise<Sent>; now?: () => number }) {
  const send = deps.send ?? deliver;
  async function one(tenant: string): Promise<number> {
    const inTenant = <T>(work: Work<T>) => withTenant(deps.appPool, deps.mintToken(tenant), work);
    await inTenant(sweepOperations);
    const claimed = await inTenant(claimOperation);
    if (claimed === null) return 0;
    if (claimed === "refused") {
      deps.log("operation.send", { outcome: "refused" });
      return 1;
    }
    const secret = (await deps.secrets(claimed.secretRef).catch(() => []))[0];
    let sent: Sent;
    if (!secret) {
      sent = { error: "not_sent", code: "no_secret" };
    } else {
      // The same bytes and the same key on every attempt, so an idempotent receiver acts once.
      const body = Buffer.from(JSON.stringify({ id: claimed.id, type: claimed.operation, arguments: claimed.args }));
      const headers = signWebhook({ secret, messageId: claimed.id, timestamp: Math.floor((deps.now ?? Date.now)() / 1000), body });
      sent = await send({ url: claimed.url, body, headers: { ...headers, "idempotency-key": claimed.id } })
        .catch(() => ({ error: "no_answer" as const, code: "send_failed" }));
    }
    const verdict = classify(sent);
    await inTenant((tx) => finishOperation(tx, claimed.id, verdict));
    deps.log("operation.send", { outcome: verdict.state, code: verdict.code });
    return 1;
  }
  return () => eachTenant(deps,
    `SELECT DISTINCT tenant_id FROM app.operation WHERE state = 'approved'
       OR (state = 'retrying' AND next_attempt_at <= now())
       OR (state = 'executing' AND claimed_at < now() - interval '10 minutes')
       OR (state = 'awaiting_approval' AND expires_at <= now())`, one, "operation.run_failed");
}

export function createWorkflowRunner(deps: OperationDeps) {
  async function one(tenant: string): Promise<number> {
    const inTenant = <T>(work: Work<T>) => withTenant(deps.appPool, deps.mintToken(tenant), work);
    let moved = 0;
    for (const id of await inTenant(openRuns)) {
      try {
        // One transaction per move: the run, and the action it asks for, change together or not at all.
        moved += await inTenant(async (tx) => {
          const run = await lockRun(tx, id);
          if (!run) return 0;
          const step = run.steps[run.step];
          const tally = step?.kind === "approval" ? await workflowStepTally(tx, run.id, run.step) : { approved: 0, rejected: 0 };
          const move = next({ state: run.state, step, due: run.due, overdue: run.overdue, ...tally, ...await waitFacts(tx, run),
            operationState: step?.kind === "action" ? await operationForStep(tx, run.id, run.step) : null });
          if (!move) return 0;
          await applyMove(tx, run, move);
          if (move.to === "waiting_action" && step?.kind === "action") {
            await requestOperation(tx, { operation: step.operation, args: run.input?.[String(run.step)] ?? {},
              reason: run.reason, workflow: { runId: run.id, step: run.step } });
          }
          deps.log("workflow.moved", { to: move.to });
          return 1;
        });
      } catch (error) {
        deps.log("workflow.run_failed", { code: code(error) });
        // A separate transaction: the failed move left nothing behind, and this counts it and delays the next try.
        try {
          await inTenant((tx) => recordFault(tx, id, code(error)));
        } catch (again) {
          deps.log("workflow.fault_not_recorded", { code: code(again) });
        }
      }
    }
    return moved;
  }
  return () => eachTenant(deps,
    `SELECT DISTINCT tenant_id FROM app.workflow_run
     WHERE suspended_at IS NULL AND (state IN ('running', 'waiting_action', 'waiting_approval', 'waiting_decision',
       'waiting_signal', 'waiting_task', 'needs_attention') OR (state = 'waiting_time' AND (resume_at <= now() OR deadline_at <= now())))`,
    one, "workflow.run_failed");
}
