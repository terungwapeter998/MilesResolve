// Console routes for further actions, their approvals, suggestions and workflows. The database checks every permission.
import { approveOperation, decideWorkflowStep, operationApprovals, rejectOperation, revokeOperation, workflowApprovals }
  from "../../modules/approval/api/index.ts";
import { cancelOperation, dismissSuggestion, eraseOperationArguments, listOperations, listSuggestions, operationHistory,
  reconcileOperation, requestFromSuggestion, requestOperation, verifyOperation,
  checkAgain, executionEvidence, executionWork, resetBreaker, stopChecking } from "../../modules/execution/api/index.ts";
import { operationDecisions, operationTypes, setOperationRule } from "../../modules/policy/api/index.ts";
import { cancelWorkflow, claimTask, compensateRun, completeTask, defineWorkflow, eraseWorkflowArguments, listWorkflows,
  moveRun, releaseTask, releaseVersion, retryRun, sendSignal, startWorkflow, suspendRun, terminateRun, workflowHistory, workflowWork }
  from "../../modules/workflow/api/index.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
type Input = { ids: string[]; query: URLSearchParams; body: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid = (v: unknown) => {
  if (typeof v !== "string" || !UUID.test(v)) throw new BadRequest("an id is missing or malformed");
  return v;
};
const reason = (v: unknown) => {
  if (typeof v !== "string" || v.trim().length < 20 || v.length > 1000) throw new BadRequest("give a reason of at least 20 characters");
  return v.trim();
};
const name = (v: unknown, pattern: RegExp) => {
  if (typeof v !== "string" || !pattern.test(v)) throw new BadRequest("a name is missing or malformed");
  return v;
};
const operationName = (v: unknown) => name(v, /^[a-z_]{1,40}\.[a-z_]{1,40}$/);
const workflowName = (v: unknown) => name(v, /^[a-z][a-z0-9_-]{1,59}$/);
const object = (v: unknown) => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new BadRequest("send an object");
  return v as Record<string, unknown>;
};
const flag = (v: unknown) => {
  if (typeof v !== "boolean") throw new BadRequest("say yes or no");
  return v;
};
const whole = (v: unknown, min: number, max: number) => {
  if (!Number.isSafeInteger(v) || (v as number) < min || (v as number) > max) throw new BadRequest("a number is missing or out of range");
  return v as number;
};
const digest = (v: unknown) => name(v, /^[0-9a-f]{64}$/);
const key = (v: unknown) => name(v, /^[A-Za-z0-9_.:-]{8,200}$/);
const note = (v: unknown) => {
  if (typeof v !== "string" || v.length > 500) throw new BadRequest("a note is at most 500 characters");
  return v.trim();
};
const instant = (v: unknown) => {
  if (typeof v !== "string" || Number.isNaN(Date.parse(v))) throw new BadRequest("give the deadline as a date and time");
  return new Date(v).toISOString();
};

export const operationRoutes: [method: string, path: RegExp, run: (tx: Tx, input: Input) => Promise<unknown>][] = [
  ["GET", /^\/api\/operations$/, async (tx) => ({
    types: await operationTypes(tx), operations: await listOperations(tx), suggestions: await listSuggestions(tx) })],
  ["POST", /^\/api\/operations$/, (tx, i) =>
    requestOperation(tx, { operation: operationName(i.body.operation), args: object(i.body.args), reason: reason(i.body.reason),
      ...(i.body.requestKey === undefined ? {} : { requestKey: key(i.body.requestKey) }) })],
  // ahead of /operations/<id>, which would otherwise take it
  ["GET", /^\/api\/operations\/work$/, (tx) => executionWork(tx)],
  ["GET", /^\/api\/operations\/([^/]+)\/evidence$/, (tx, i) => executionEvidence(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/operations\/([^/]+)\/check$/, (tx, i) => checkAgain(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/operations\/([^/]+)\/stop-checking$/, (tx, i) => stopChecking(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/operations\/destinations\/reset$/, (tx, i) => resetBreaker(tx, operationName(i.body.operation))],
  ["POST", /^\/api\/operations\/rules$/, (tx, i) => setOperationRule(tx, {
    operation: operationName(i.body.operation), enabled: flag(i.body.enabled),
    maxAmountMinor: i.body.maxAmountMinor === null ? null : whole(i.body.maxAmountMinor, 1, Number.MAX_SAFE_INTEGER),
    currency: i.body.currency === null ? null : name(i.body.currency, /^[A-Z]{3}$/),
    approvalsRequired: whole(i.body.approvalsRequired, 1, 5), approvalTtlMinutes: whole(i.body.approvalTtlMinutes, 5, 10_080),
    maxPerDay: whole(i.body.maxPerDay, 0, 10_000), reason: reason(i.body.reason) })],
  ["GET", /^\/api\/operations\/([^/]+)$/, async (tx, i) => {
    const id = uuid(i.ids[0]);
    return { decisions: await operationDecisions(tx, id), approvals: await operationApprovals(tx, id), ...(await operationHistory(tx, id)) };
  }],
  ["POST", /^\/api\/operations\/([^/]+)\/approve$/, (tx, i) => approveOperation(tx, uuid(i.ids[0]), digest(i.body.payloadSha256), reason(i.body.reason))],
  ["POST", /^\/api\/operations\/([^/]+)\/reject$/, (tx, i) => rejectOperation(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/operations\/([^/]+)\/revoke$/, (tx, i) => revokeOperation(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/operations\/([^/]+)\/cancel$/, (tx, i) => cancelOperation(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/operations\/([^/]+)\/reconcile$/, (tx, i) => reconcileOperation(tx, uuid(i.ids[0]), flag(i.body.happened), reason(i.body.reason))],
  ["POST", /^\/api\/operations\/([^/]+)\/verify$/, (tx, i) => verifyOperation(tx, uuid(i.ids[0]), flag(i.body.confirmed), reason(i.body.reason))],
  ["POST", /^\/api\/operations\/([^/]+)\/erase$/, (tx, i) => eraseOperationArguments(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/suggestions\/([^/]+)\/request$/, (tx, i) => requestFromSuggestion(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/suggestions\/([^/]+)\/dismiss$/, (tx, i) => dismissSuggestion(tx, uuid(i.ids[0]))],
  ["GET", /^\/api\/workflows$/, (tx) => listWorkflows(tx)],
  ["POST", /^\/api\/workflows$/, (tx, i) => {
    if (!Array.isArray(i.body.steps) || i.body.steps.length < 1 || i.body.steps.length > 20) throw new BadRequest("give 1 to 20 steps");
    return defineWorkflow(tx, workflowName(i.body.name), i.body.steps, reason(i.body.reason),
      i.body.draft === undefined ? false : flag(i.body.draft));
  }],
  ["POST", /^\/api\/workflows\/runs$/, async (tx, i) => ({
    id: await startWorkflow(tx, workflowName(i.body.name), object(i.body.input), reason(i.body.reason), {
      ...(i.body.startKey === undefined ? {} : { startKey: key(i.body.startKey) }),
      ...(i.body.deadlineAt === undefined ? {} : { deadlineAt: instant(i.body.deadlineAt) }),
      ...(i.body.subjectId === undefined ? {} : { subjectId: uuid(i.body.subjectId) }) }) })],
  ["GET", /^\/api\/workflows\/work$/, (tx) => workflowWork(tx)],
  ["POST", /^\/api\/workflows\/versions$/, (tx, i) => releaseVersion(tx, workflowName(i.body.name), whole(i.body.version, 1, 1_000_000),
    name(i.body.state, /^(active|retired)$/) as "active" | "retired")],
  ["POST", /^\/api\/workflows\/runs\/([^/]+)\/signal$/, (tx, i) => sendSignal(tx, uuid(i.ids[0]),
    name(i.body.signal, /^[a-z][a-z0-9_]{1,59}$/), key(i.body.key), i.body.note === undefined ? null : note(i.body.note))],
  ["POST", /^\/api\/workflows\/runs\/([^/]+)\/(suspend|resume)$/, (tx, i) => suspendRun(tx, uuid(i.ids[0]), i.ids[1] === "suspend")],
  ["POST", /^\/api\/workflows\/runs\/([^/]+)\/terminate$/, (tx, i) => terminateRun(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/workflows\/runs\/([^/]+)\/retry$/, (tx, i) => retryRun(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/workflows\/runs\/([^/]+)\/move$/, (tx, i) => moveRun(tx, uuid(i.ids[0]), whole(i.body.version, 2, 1_000_000))],
  ["POST", /^\/api\/workflows\/runs\/([^/]+)\/compensate$/, async (tx, i) => ({
    id: await compensateRun(tx, uuid(i.ids[0]), object(i.body.input), reason(i.body.reason)) })],
  ["POST", /^\/api\/workflows\/tasks\/([^/]+)\/claim$/, (tx, i) => claimTask(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/workflows\/tasks\/([^/]+)\/release$/, (tx, i) => releaseTask(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/workflows\/tasks\/([^/]+)\/(done|declined)$/, (tx, i) =>
    completeTask(tx, uuid(i.ids[0]), i.ids[1] as "done" | "declined", note(i.body.reason))],
  ["GET", /^\/api\/workflows\/runs\/([^/]+)$/, async (tx, i) => ({
    history: await workflowHistory(tx, uuid(i.ids[0])), approvals: await workflowApprovals(tx, uuid(i.ids[0])) })],
  ["POST", /^\/api\/workflows\/runs\/([^/]+)\/(approve|reject)$/, (tx, i) =>
    decideWorkflowStep(tx, uuid(i.ids[0]), whole(i.body.step, 0, 19), i.ids[1] === "approve", reason(i.body.reason))],
  ["POST", /^\/api\/workflows\/runs\/([^/]+)\/cancel$/, (tx, i) => cancelWorkflow(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/workflows\/runs\/([^/]+)\/erase$/, (tx, i) => eraseWorkflowArguments(tx, uuid(i.ids[0]))],
];
