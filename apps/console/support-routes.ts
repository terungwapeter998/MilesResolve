// Console routes for support cases. The database checks every permission and every transition. A customer message is asked
// for as an ordinary external action, so it is approved, sent and recorded like any other.
import * as support from "../../modules/support/api/index.ts";
import { requestOperation } from "../../modules/execution/api/index.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
type Input = { ids: string[]; query: URLSearchParams; body: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid = (v: unknown) => {
  if (typeof v !== "string" || !UUID.test(v)) throw new BadRequest("an id is missing or malformed");
  return v;
};
const optionalId = (v: unknown) => (v === undefined || v === null || v === "" ? null : uuid(v));
const text = (v: unknown, min: number, max: number, what: string) => {
  if (typeof v !== "string" || v.trim().length < min || v.trim().length > max) throw new BadRequest(`${what}: ${min} to ${max} characters`);
  return v.trim();
};
const oneOf = <T extends string>(v: unknown, allowed: readonly T[]): T => {
  if (!allowed.includes(v as T)) throw new BadRequest(`say one of: ${allowed.join(", ")}`);
  return v as T;
};
const whole = (v: unknown, min: number, max: number, what: string) => {
  if (!Number.isInteger(v) || (v as number) < min || (v as number) > max) throw new BadRequest(`${what}: ${min} to ${max}`);
  return v as number;
};
const yes = (v: unknown) => v === true;
const list = (v: unknown, pattern: RegExp, max: number) => {
  if (!Array.isArray(v) || v.length > max || !v.every((x) => typeof x === "string" && pattern.test(x))) throw new BadRequest("a list is malformed");
  return v as string[];
};

const STATES = ["open", "in_progress", "waiting_customer", "waiting_internal", "waiting_external", "closed", "cancelled"] as const;
const FLAGS = /^(security|safety|payment_dispute|fraud|data_exposure|legal|account_compromise)$/;
const RESOLUTIONS = ["information", "technical_fix", "account_fix", "order_addressed", "replacement", "refund", "service_restored",
  "complaint_investigated", "education", "referred", "provider_resolution", "other"] as const;
const LINKS = ["related", "duplicate_of", "child_of", "follow_up_of"] as const;
const SOURCES = ["customer", "agent", "ai_accepted", "correction"] as const; // "rule" and "external" are not a person's to claim

/** Only what was sent is changed. */
function change(b: Record<string, unknown>): support.Change {
  const c: support.Change = {};
  if (b.subject !== undefined) c.subject = text(b.subject, 1, 200, "subject");
  if (b.queueId !== undefined) c.queueId = optionalId(b.queueId);
  if (b.assignedTo !== undefined) c.assignedTo = optionalId(b.assignedTo);
  if (b.urgency !== undefined) c.urgency = whole(b.urgency, 1, 4, "urgency");
  if (b.impact !== undefined) c.impact = whole(b.impact, 1, 4, "impact");
  if (b.riskFlags !== undefined) c.riskFlags = list(b.riskFlags, FLAGS, 7);
  if (b.priority !== undefined) { c.priority = whole(b.priority, 1, 4, "priority"); c.priorityOverride = true; }
  if (b.priorityOverride === false) c.priorityOverride = false;
  if (b.language !== undefined) c.language = b.language === null ? null : text(b.language, 2, 3, "language");
  if (b.state !== undefined) c.state = oneOf(b.state, STATES); // resolved is reached only through a resolution
  if (b.outcome !== undefined) c.outcome = oneOf(b.outcome, ["duplicate", "invalid", "no_response"]);
  return c;
}
const version = (b: Record<string, unknown>) => whole(b.version, 1, 1_000_000, "version");

export const supportRoutes: [method: string, path: RegExp, run: (tx: Tx, input: Input) => Promise<unknown>][] = [
  ["GET", /^\/api\/support\/cases$/, (tx, i) => {
    const priority = i.query.get("priority"), reference = i.query.get("reference");
    return support.listCases(tx, { view: oneOf(i.query.get("view") ?? "open", support.VIEWS), queueId: optionalId(i.query.get("queue")),
      priority: priority ? whole(Number(priority), 1, 4, "priority") : null, customerId: optionalId(i.query.get("customer")),
      reference: reference ? text(reference, 4, 20, "reference").toUpperCase() : null,
      page: whole(Number(i.query.get("page") ?? "0"), 0, 1000, "page") });
  }],
  ["POST", /^\/api\/support\/cases$/, (tx, i) => support.createCase(tx, text(i.body.subject, 1, 200, "subject"), optionalId(i.body.queueId))],
  ["GET", /^\/api\/support\/cases\/([^/]+)$/, (tx, i) => support.getCase(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/support\/cases\/([^/]+)$/, (tx, i) => support.changeCase(tx, uuid(i.ids[0]), version(i.body), change(i.body))],
  ["POST", /^\/api\/support\/cases\/([^/]+)\/classify$/, (tx, i) => support.classify(tx, uuid(i.ids[0]), version(i.body),
    uuid(i.body.categoryId), oneOf(i.body.source ?? "agent", SOURCES), i.body.reason ? text(i.body.reason, 1, 500, "reason") : null)],
  ["POST", /^\/api\/support\/cases\/([^/]+)\/notes$/, (tx, i) =>
    support.addNote(tx, uuid(i.ids[0]), text(i.body.body, 1, 4000, "note"), yes(i.body.restricted))],
  ["POST", /^\/api\/support\/cases\/([^/]+)\/reply$/, async (tx, i) => {
    const caseId = uuid(i.ids[0]);
    const asked = await requestOperation(tx, {
      operation: "support.message_send", args: await support.replyArguments(tx, caseId, text(i.body.message, 1, 4000, "message")),
      reason: "Reply to the customer on this support case.", requestKey: text(i.body.requestKey, 8, 64, "request key") });
    await support.saveDraft(tx, caseId, ""); // it is an action now, and no longer a draft
    return asked;
  }],
  ["POST", /^\/api\/support\/cases\/([^/]+)\/actions$/, (tx, i) => support.linkAction(tx, uuid(i.ids[0]), uuid(i.body.operationId))],
  ["POST", /^\/api\/support\/cases\/([^/]+)\/messages$/, (tx, i) => support.linkMessageToCase(tx, uuid(i.ids[0]), uuid(i.body.receiptId))],
  ["POST", /^\/api\/support\/cases\/([^/]+)\/escalations$/, (tx, i) => support.escalate(tx, uuid(i.ids[0]),
    oneOf(i.body.trigger, ["specialist", "customer_impact", "repeated_attempts", "provider_dependency", "management"]),
    text(i.body.note, 10, 1000, "why"), optionalId(i.body.toQueue))],
  ["POST", /^\/api\/support\/escalations\/([^/]+)$/, (tx, i) => support.moveEscalation(tx, uuid(i.ids[0]),
    oneOf(i.body.state, ["acknowledged", "resolved", "cancelled"]), i.body.note ? text(i.body.note, 10, 1000, "note") : null)],
  ["POST", /^\/api\/support\/cases\/([^/]+)\/resolutions$/, (tx, i) => support.proposeResolution(tx, uuid(i.ids[0]), version(i.body),
    { category: oneOf(i.body.category, RESOLUTIONS), summary: text(i.body.summary, 10, 2000, "summary"), operationId: optionalId(i.body.operationId) })],
  ["POST", /^\/api\/support\/resolutions\/([^/]+)\/decide$/, (tx, i) =>
    support.decideResolution(tx, uuid(i.ids[0]), version(i.body), yes(i.body.accept))],
  ["POST", /^\/api\/support\/resolutions\/([^/]+)\/evidence$/, (tx, i) => support.attachResolutionEvidence(tx, uuid(i.ids[0]), {
    operationId: optionalId(i.body.operationId), informedOperationId: optionalId(i.body.informedOperationId),
    confirmationReceiptId: optionalId(i.body.confirmationReceiptId) })],
  ["POST", /^\/api\/support\/cases\/([^/]+)\/links$/, (tx, i) => support.linkCases(tx, uuid(i.ids[0]), uuid(i.body.otherId),
    oneOf(i.body.kind, LINKS), text(i.body.reason, 10, 500, "reason"))],
  ["POST", /^\/api\/support\/links\/([^/]+)\/remove$/, (tx, i) => support.unlinkCases(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/support\/cases\/([^/]+)\/merge$/, (tx, i) =>
    support.merge(tx, uuid(i.ids[0]), version(i.body), uuid(i.body.intoId), text(i.body.reason, 10, 500, "reason"))],
  ["POST", /^\/api\/support\/cases\/([^/]+)\/split$/, (tx, i) =>
    support.split(tx, uuid(i.ids[0]), text(i.body.subject, 1, 200, "subject"), text(i.body.reason, 10, 500, "reason"))],
  ["GET", /^\/api\/support\/notifications$/, (tx) => support.notifications(tx)],
  ["POST", /^\/api\/support\/notifications\/([^/]+)$/, (tx, i) => support.readNotification(tx, uuid(i.ids[0]))],
  ["GET", /^\/api\/support\/metrics$/, (tx, i) => support.metrics(tx, whole(Number(i.query.get("days") ?? "30"), 1, 365, "days"))],
  ["GET", /^\/api\/support\/quality$/, (tx) => support.quality(tx)],
  ["POST", /^\/api\/support\/intake\/([^/]+)\/retry$/, (tx, i) => support.retryIntake(tx, uuid(i.ids[0]))],
  ["GET", /^\/api\/support\/setup$/, (tx) => support.setup(tx)],
  ["POST", /^\/api\/support\/setup\/queues$/, (tx, i) => support.saveQueue(tx, {
    id: optionalId(i.body.id), name: text(i.body.name, 1, 80, "name"), restricted: yes(i.body.restricted), calendarId: optionalId(i.body.calendarId),
    assignment: oneOf(i.body.assignment, ["manual", "least_loaded"]), capacity: whole(i.body.capacity, 1, 500, "capacity"),
    requiredSkill: i.body.requiredSkill ? text(i.body.requiredSkill, 1, 40, "skill") : null,
    escalationQueueId: optionalId(i.body.escalationQueueId), active: i.body.active !== false })],
  ["POST", /^\/api\/support\/setup\/members$/, (tx, i) => i.body.remove === true
    ? support.removeMember(tx, uuid(i.body.queueId), uuid(i.body.principalId))
    : support.saveMember(tx, uuid(i.body.queueId), uuid(i.body.principalId), list(i.body.skills ?? [], /^[a-z0-9_:-]{1,40}$/, 30),
      i.body.available !== false)],
  ["POST", /^\/api\/support\/setup\/categories$/, (tx, i) => support.saveCategory(tx, {
    code: text(i.body.code, 2, 60, "code"), name: text(i.body.name, 1, 80, "name"), queueId: optionalId(i.body.queueId),
    impact: whole(i.body.impact, 1, 4, "impact"), needsVerifiedAction: yes(i.body.needsVerifiedAction), needsApproval: yes(i.body.needsApproval),
    needsCustomerInformed: i.body.needsCustomerInformed !== false, needsCustomerConfirmation: yes(i.body.needsCustomerConfirmation),
    active: i.body.active !== false })],
  ["POST", /^\/api\/support\/setup\/sla$/, (tx, i) => support.saveSla(tx, {
    priority: whole(i.body.priority, 1, 4, "priority"), firstResponseMinutes: whole(i.body.firstResponseMinutes, 1, 525600, "minutes"),
    resolutionMinutes: whole(i.body.resolutionMinutes, 1, 525600, "minutes"), warningPercent: whole(i.body.warningPercent ?? 80, 1, 99, "warning"),
    pauseOnCustomer: i.body.pauseOnCustomer !== false, pauseOnExternal: yes(i.body.pauseOnExternal) })],
  ["POST", /^\/api\/support\/setup\/calendars$/, (tx, i) => {
    if (typeof i.body.hours !== "object" || i.body.hours === null) throw new BadRequest("give the opening hours");
    return support.saveCalendar(tx, { name: text(i.body.name, 1, 80, "name"), timezone: text(i.body.timezone, 1, 60, "time zone"),
      hours: i.body.hours, holidays: list(i.body.holidays ?? [], /^\d{4}-\d{2}-\d{2}$/, 366) });
  }],
  ["POST", /^\/api\/support\/setup\/templates$/, (tx, i) =>
    support.saveTemplate(tx, text(i.body.name, 1, 80, "name"), text(i.body.language, 2, 3, "language"), text(i.body.body, 1, 4000, "text"))],
  ["POST", /^\/api\/support\/setup\/settings$/, (tx, i) => support.saveSettings(tx, yes(i.body.autoIntake),
    whole(i.body.reopenDays, 0, 365, "days"), optionalId(i.body.defaultQueueId))],
];
