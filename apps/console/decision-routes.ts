// Console routes for Phase 15: policies and their lifecycle, decisions, and simulation. The database checks every change.
// A decision returned here is eligibility under policy. It permits nothing: sending and acting have their own routes and rules.
import {
  approvePolicy, coverage, createDraft, decide, decisionRecord, decisions, editDraft, impact, policies, policyDetail, publishPolicy,
  replayDecision, resumePolicy, retirePolicy, returnPolicy, simulate, submitPolicy, suspendPolicy, testPolicy, validatePolicy,
  type DecisionContext, type DecisionFact,
} from "../../modules/policy/api/index.ts";
import { serverFacts } from "../shared/decision-facts.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
type Input = { ids: string[]; query: URLSearchParams; body: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const uuid = (v: unknown) => {
  if (typeof v !== "string" || !UUID.test(v)) throw new BadRequest("an id is missing or malformed");
  return v;
};
const optionalUuid = (v: unknown) => (v === undefined || v === null ? undefined : uuid(v));
const match = (v: unknown, pattern: RegExp, what: string) => {
  if (typeof v !== "string" || !pattern.test(v)) throw new BadRequest(`${what} is missing or malformed`);
  return v;
};
const key = (v: unknown) => match(v, /^[a-z][a-z0-9_.-]{2,79}$/, "the policy key");
const reason = (v: unknown) => {
  if (typeof v !== "string" || v.trim().length < 20 || v.length > 1000) throw new BadRequest("give a reason of at least 20 characters");
  return v.trim();
};
const object = (v: unknown) => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new BadRequest("send an object");
  return v as Record<string, unknown>;
};
const context = (v: unknown): DecisionContext => {
  const given = object(v ?? {});
  const out: Record<string, string> = {};
  for (const [k, value] of Object.entries(given)) {
    if (!["jurisdiction", "channel", "customerClass", "product"].includes(k)) throw new BadRequest(`unknown context field ${k}`);
    out[k] = match(value, /^.{1,60}$/, k);
  }
  return out;
};
const facts = (v: unknown) => {
  if (!Array.isArray(v) || v.length > 100) throw new BadRequest("facts is a list of up to 100");
  return v as DecisionFact[];
};
const at = (i: Input) => {
  const version = Number(i.ids[1]);
  if (!Number.isInteger(version) || version < 1) throw new BadRequest("a version is missing");
  return [key(i.ids[0]), version] as const;
};
const moved = (change: (tx: Tx, key: string, version: number, why: string) => Promise<unknown>) =>
  (tx: Tx, i: Input) => change(tx, ...at(i), reason(i.body.reason));
const instant = (v: unknown) => (typeof v === "string" && v !== "" ? v : null);

const VERSION = String.raw`^\/api\/policies\/([^/]+)\/(\d+)`;
const route = (suffix: string) => new RegExp(`${VERSION}${suffix}$`);

export const decisionRoutes: [method: string, path: RegExp, run: (tx: Tx, input: Input) => Promise<unknown>][] = [
  ["GET", /^\/api\/policies$/, (tx) => policies(tx)],
  ["POST", /^\/api\/policies$/, (tx, i) => createDraft(tx, object(i.body.document))],
  ["GET", route(""), (tx, i) => policyDetail(tx, ...at(i))],
  ["POST", route(""), (tx, i) => editDraft(tx, ...at(i), object(i.body.document))],
  ["POST", route("/validate"), (tx, i) => validatePolicy(tx, ...at(i))],
  ["POST", route("/test"), (tx, i) => testPolicy(tx, ...at(i))],
  ["POST", route("/submit"), (tx, i) => submitPolicy(tx, ...at(i))],
  ["POST", route("/return"), moved(returnPolicy)],
  ["POST", route("/approve"), moved(approvePolicy)],
  ["POST", route("/publish"), (tx, i) =>
    publishPolicy(tx, ...at(i), reason(i.body.reason), instant(i.body.effectiveFrom), instant(i.body.effectiveTo))],
  ["POST", route("/suspend"), moved(suspendPolicy)],
  ["POST", route("/resume"), moved(resumePolicy)],
  ["POST", route("/retire"), moved(retirePolicy)],
  ["POST", route("/simulate"), (tx, i) => {
    const [name, version] = at(i);
    return simulate(tx, { key: name, version }, { facts: facts(i.body.facts), context: context(i.body.context),
      ...(typeof i.body.at === "string" ? { at: i.body.at } : {}) });
  }],
  ["GET", route("/impact"), (tx, i) => impact(tx, ...at(i))],
  ["GET", route("/coverage"), (tx, i) => coverage(tx, ...at(i))],

  ["POST", /^\/api\/decisions$/, async (tx, i) => {
    const subject = object(i.body.subject);
    const receiptId = optionalUuid(i.body.receiptId);
    const causationId = optionalUuid(i.body.causationId), correlationId = optionalUuid(i.body.correlationId);
    return decide(tx, {
      idempotencyKey: match(i.body.idempotencyKey, /^[A-Za-z0-9_.:-]{8,200}$/, "the idempotency key"),
      decisionType: key(i.body.decisionType),
      subject: { type: match(subject.type, /^[a-z_]{2,40}$/, "the subject type"), id: match(subject.id, /^[A-Za-z0-9._:/#-]{1,100}$/, "the subject id") },
      context: context(i.body.context), facts: facts(i.body.facts),
      ...(receiptId ? { receiptId } : {}), ...(causationId ? { causationId } : {}), ...(correlationId ? { correlationId } : {}),
    }, receiptId ? await serverFacts(tx, receiptId) : []);
  }],
  ["GET", /^\/api\/decisions$/, (tx, i) => decisions(tx, i.query.get("type"))],
  ["GET", /^\/api\/decisions\/([^/]+)$/, (tx, i) => decisionRecord(tx, uuid(i.ids[0]))],
  ["GET", /^\/api\/decisions\/([^/]+)\/replay$/, (tx, i) => replayDecision(tx, uuid(i.ids[0]))],
];
