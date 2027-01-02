// Console routes of the people's workspace. Reads come from the workspace module; anything that changes a case goes through
// the support module, so there is one set of rules for it.
import * as workspace from "../../modules/workspace/api/index.ts";
import * as support from "../../modules/support/api/index.ts";
import { openMessage } from "../../modules/interaction/api/index.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
type Input = { ids: string[]; query: URLSearchParams; body: Record<string, unknown>; content: (receiptId: string) => Promise<string | null> };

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
const many = <T>(v: unknown, max: number, each: (x: unknown) => T): T[] => {
  if (!Array.isArray(v) || v.length > max) throw new BadRequest("a list is malformed");
  return v.map(each);
};
const RATING = ["met", "partly", "not_met", "not_applicable"] as const;

/** The conversation as one timeline, latest ten customer messages with their words. Each reading is recorded, as anywhere. */
async function conversation(tx: Tx, i: Input) {
  const found = await support.getCase(tx, uuid(i.ids[0]));
  const inbound = [];
  for (const m of (found.messages as { receiptId: string; receivedAt: Date }[]).slice(-10)) {
    const opened = await openMessage(tx, m.receiptId);
    inbound.push({ direction: "from_customer" as const, at: m.receivedAt, receiptId: m.receiptId,
      channel: (opened.message as { channel?: string }).channel ?? null, sender: opened.sender,
      text: opened.message.hasBody ? await i.content(m.receiptId) : null });
  }
  const outbound = (found.actions as { kind: string; message: string | null; state: string; evidence: string | null; createdAt: Date }[])
    .filter((a) => a.kind !== "action")
    .map((a) => ({ direction: "to_customer" as const, at: a.createdAt, state: a.state, evidence: a.evidence, text: a.message }));
  return { language: (found.case as { language?: string | null }).language ?? null,
    earlier: Math.max(0, found.messages.length - 10),
    entries: [...inbound, ...outbound].sort((a, b) => new Date(a.at).getTime() - new Date(b.at).getTime()) };
}

/** Each case is moved on its own, against the version that was previewed, so one refusal does not hide the others. */
async function reassignMany(tx: Tx, i: Input) {
  const to = optionalId(i.body.to), reason = text(i.body.reason, 10, 500, "reason");
  const items = many(i.body.cases, 50, (x) => {
    const c = x as { id?: unknown; version?: unknown };
    return { id: uuid(c?.id), version: whole(c?.version, 1, 1_000_000, "version") };
  });
  if (items.length === 0) throw new BadRequest("choose at least one case");
  await tx.query("SELECT app.require('support.manage')");
  const results = [];
  for (const item of items) {
    await tx.query("SAVEPOINT one_case");
    try {
      await support.changeCase(tx, item.id, item.version, { assignedTo: to });
      await support.addNote(tx, item.id, `Reassigned by a supervisor: ${reason}`, false);
      await tx.query("RELEASE SAVEPOINT one_case");
      results.push({ id: item.id, done: true });
    } catch (error) {
      await tx.query("ROLLBACK TO SAVEPOINT one_case");
      const code = (error as { code?: string }).code;
      results.push({ id: item.id, done: false, why: code === "55000" ? (error as Error).message
        : code === "23514" ? "that person is not eligible for this case's queue" : code === "42501" ? "not permitted" : "failed" });
    }
  }
  return { results };
}

export const workspaceRoutes: [method: string, path: RegExp, run: (tx: Tx, input: Input) => Promise<unknown>][] = [
  ["GET", /^\/api\/workspace\/me$/, async (tx) => ({ ...(await workspace.me(tx)), preference: await workspace.getPreference(tx),
    people: await workspace.people(tx).catch(() => []), at: new Date().toISOString() })],
  ["GET", /^\/api\/workspace\/home$/, (tx) => workspace.home(tx)],
  ["GET", /^\/api\/workspace\/changes$/, (tx, i) => workspace.changes(tx, optionalId(i.query.get("case")))],
  ["POST", /^\/api\/workspace\/name$/, (tx, i) => workspace.setName(tx, text(i.body.name, 2, 60, "name"))],
  ["POST", /^\/api\/workspace\/availability$/, (tx, i) => support.setAvailability(tx, i.body.available === true)],
  ["POST", /^\/api\/workspace\/preference$/, (tx, i) => workspace.savePreference(tx, {
    muted: many(i.body.muted, 5, (x) => oneOf(x, ["assigned", "customer_reply", "reopened", "mention", "request_answered"])),
    refreshSeconds: whole(i.body.refreshSeconds, 15, 600, "seconds"),
    savedViews: many(i.body.savedViews, 10, (x) => {
      const v = x as { name?: unknown; view?: unknown; priority?: unknown; queueId?: unknown };
      return { name: text(v?.name, 1, 40, "name"), view: oneOf(v?.view, support.VIEWS),
        priority: v?.priority ? whole(v.priority, 1, 4, "priority") : null, queueId: optionalId(v?.queueId) };
    }) })],
  ["POST", /^\/api\/workspace\/notifications\/([^/]+)\/dismiss$/, (tx, i) => support.dismissNotification(tx, uuid(i.ids[0]))],

  ["GET", /^\/api\/workspace\/cases\/([^/]+)$/, async (tx, i) => {
    await tx.query("SELECT app.require('support.read')");
    // a refusal aborts the transaction, so it is tried behind a savepoint: a reader gets the case without assistance
    await tx.query("SAVEPOINT assistance");
    const assist = await workspace.assist(tx, uuid(i.ids[0])).catch(async (e) => {
      if ((e as { code?: string }).code !== "42501") throw e;
      await tx.query("ROLLBACK TO SAVEPOINT assistance");
      return { enabled: false };
    });
    return { assist, requests: await support.requestsFor(tx, uuid(i.ids[0])), draft: await support.draftOf(tx, uuid(i.ids[0])) };
  }],
  ["GET", /^\/api\/workspace\/cases\/([^/]+)\/conversation$/, conversation],
  ["GET", /^\/api\/workspace\/cases\/([^/]+)\/summary$/, (tx, i) => workspace.handoverSummary(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/workspace\/cases\/([^/]+)\/notes$/, (tx, i) => support.noteWithMentions(tx, uuid(i.ids[0]),
    text(i.body.body, 1, 4000, "note"), i.body.restricted === true, many(i.body.mentions ?? [], 20, uuid))],
  ["POST", /^\/api\/workspace\/cases\/([^/]+)\/draft$/, (tx, i) => {
    if (typeof i.body.body !== "string" || i.body.body.length > 4000) throw new BadRequest("draft: at most 4000 characters");
    return support.saveDraft(tx, uuid(i.ids[0]), i.body.body);
  }],
  ["POST", /^\/api\/workspace\/cases\/([^/]+)\/requests$/, (tx, i) => support.ask(tx, uuid(i.ids[0]),
    oneOf(i.body.kind, ["handover", "assistance", "follow_up"]), uuid(i.body.assignee), text(i.body.detail, 10, 2000, "detail"),
    i.body.dueAt ? text(i.body.dueAt, 10, 40, "due") : null)],
  ["POST", /^\/api\/workspace\/requests\/([^/]+)$/, (tx, i) => support.answer(tx, uuid(i.ids[0]),
    oneOf(i.body.state, ["accepted", "declined", "done", "withdrawn"]), i.body.answer ? text(i.body.answer, 1, 1000, "answer") : null)],
  ["POST", /^\/api\/workspace\/cases\/([^/]+)\/feedback$/, (tx, i) => workspace.feedback(tx, { caseId: uuid(i.ids[0]),
    subjectKind: oneOf(i.body.subjectKind, ["proposal", "interpretation", "from_records"]), subjectId: optionalId(i.body.subjectId),
    verdict: oneOf(i.body.verdict, ["useful", "not_useful", "wrong", "unsafe"]),
    reason: i.body.reason ? text(i.body.reason, 1, 500, "reason") : null })],

  ["GET", /^\/api\/workspace\/team$/, (tx) => workspace.team(tx)],
  ["GET", /^\/api\/workspace\/team\/([^/]+)\/cases$/, (tx, i) => workspace.casesOf(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/workspace\/team\/reassign$/, reassignMany],
  ["GET", /^\/api\/workspace\/command$/, (tx, i) => workspace.commandCentre(tx, whole(Number(i.query.get("days") ?? "7"), 1, 90, "days"))],
  ["GET", /^\/api\/workspace\/reviews$/, (tx) => workspace.reviews(tx)],
  ["POST", /^\/api\/workspace\/reviews$/, (tx, i) => workspace.writeReview(tx, { caseId: uuid(i.body.caseId), reviewed: uuid(i.body.reviewed),
    accuracy: oneOf(i.body.accuracy, RATING), process: oneOf(i.body.process, RATING), tone: oneOf(i.body.tone, RATING),
    coaching: text(i.body.coaching, 10, 4000, "coaching") })],
  ["POST", /^\/api\/workspace\/reviews\/([^/]+)$/, (tx, i) => workspace.moveReview(tx, uuid(i.ids[0]),
    oneOf(i.body.state, ["shared", "acknowledged"]), i.body.response ? text(i.body.response, 1, 2000, "response") : null)],
  ["GET", /^\/api\/workspace\/settings$/, async (tx) => workspace.getSettings(tx)],
  ["POST", /^\/api\/workspace\/settings$/, (tx, i) => workspace.saveSettings(tx, { assistEnabled: i.body.assistEnabled !== false,
    staleHours: whole(i.body.staleHours, 1, 720, "hours"), unassignedAlert: whole(i.body.unassignedAlert, 1, 100000, "count"),
    approvalAgeHours: whole(i.body.approvalAgeHours, 1, 720, "hours") })],
];
