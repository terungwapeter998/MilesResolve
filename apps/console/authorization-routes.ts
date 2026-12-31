// Console routes for Phase 16: authorization decisions, approval requests, grants and workspace rules. The database checks
// every change. Nothing here performs an operation: a grant only lets the code that does perform one check it.
import {
  approvalRequests, authorize, cancelRequest, claimRequest, decisionDetail, decisions, grants, issueGrant, operations,
  requestApproval, revokeGrant, rules, setRule, vote,
} from "../../modules/authorization/api/index.ts";
import { BadRequest } from "./api.ts"; // used only inside handlers, so the two files may import each other

type Tx = { query(text: string, params?: unknown[]): Promise<unknown> };
type Input = { ids: string[]; query: URLSearchParams; body: Record<string, unknown> };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const match = (v: unknown, pattern: RegExp, what: string) => {
  if (typeof v !== "string" || !pattern.test(v)) throw new BadRequest(`${what} is missing or malformed`);
  return v;
};
const uuid = (v: unknown) => match(v, UUID, "an id");
const operation = (v: unknown) => match(v, /^[a-z_]+[.][a-z_]+$/, "the operation");
const reason = (v: unknown, least = 10) => {
  if (typeof v !== "string" || v.trim().length < least || v.length > 1000) throw new BadRequest(`give a reason of at least ${least} characters`);
  return v.trim();
};
const whole = (v: unknown, max: number) => {
  if (!Number.isInteger(v) || (v as number) < 0 || (v as number) > max) throw new BadRequest("a number is out of range");
  return v as number;
};
const amount = (v: unknown) => (v === null || v === undefined ? null : whole(v, Number.MAX_SAFE_INTEGER));
const object = (v: unknown) => {
  if (typeof v !== "object" || v === null || Array.isArray(v)) throw new BadRequest("send an object");
  return v as Record<string, unknown>;
};

export const authorizationRoutes: [method: string, path: RegExp, run: (tx: Tx, input: Input) => Promise<unknown>][] = [
  ["GET", /^\/api\/authorization\/operations$/, (tx) => operations(tx)],
  ["GET", /^\/api\/authorization\/decisions$/, (tx) => decisions(tx)],
  ["POST", /^\/api\/authorization\/decisions$/, (tx, i) => authorize(tx, {
    idempotencyKey: match(i.body.idempotencyKey, /^[A-Za-z0-9_.:-]{8,200}$/, "the idempotency key"),
    operation: operation(i.body.operation),
    resourceType: match(i.body.resourceType, /^[a-z_]{2,40}$/, "the resource type"),
    resourceId: match(i.body.resourceId, /^[A-Za-z0-9._:/#-]{1,100}$/, "the resource id"),
    ...(i.body.parameters === undefined ? {} : { parameters: object(i.body.parameters) }),
    ...(i.body.businessDecisionId ? { businessDecisionId: uuid(i.body.businessDecisionId) } : {}),
  })],
  ["GET", /^\/api\/authorization\/decisions\/([^/]+)$/, (tx, i) => decisionDetail(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/authorization\/decisions\/([^/]+)\/approval$/, (tx, i) => requestApproval(tx, uuid(i.ids[0]), reason(i.body.reason))],
  ["POST", /^\/api\/authorization\/decisions\/([^/]+)\/grant$/, (tx, i) =>
    issueGrant(tx, uuid(i.ids[0]), match(i.body.audience, /^[a-z]+[.][a-z_]+$/, "the audience"))],

  ["GET", /^\/api\/authorization\/requests$/, (tx) => approvalRequests(tx)],
  ["POST", /^\/api\/authorization\/requests\/([^/]+)\/claim$/, (tx, i) => claimRequest(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/authorization\/requests\/([^/]+)\/cancel$/, (tx, i) => cancelRequest(tx, uuid(i.ids[0]))],
  ["POST", /^\/api\/authorization\/requests\/([^/]+)\/(approved|rejected|revoked)$/, (tx, i) =>
    vote(tx, uuid(i.ids[0]), i.ids[1] as "approved" | "rejected" | "revoked", reason(i.body.reason))],

  ["GET", /^\/api\/authorization\/grants$/, (tx) => grants(tx)],
  ["POST", /^\/api\/authorization\/grants\/([^/]+)\/revoke$/, (tx, i) => revokeGrant(tx, uuid(i.ids[0]), reason(i.body.reason))],

  ["GET", /^\/api\/authorization\/rules$/, (tx) => rules(tx)],
  ["POST", /^\/api\/authorization\/rules$/, (tx, i) => {
    if (typeof i.body.enabled !== "boolean" || typeof i.body.requireMfa !== "boolean" || typeof i.body.enforce !== "boolean") {
      throw new BadRequest("say yes or no for enabled, second factor and enforce");
    }
    return setRule(tx, {
      operation: operation(i.body.operation), enabled: i.body.enabled, minRisk: whole(i.body.minRisk, 4),
      minApprovals: whole(i.body.minApprovals, 5), requireMfa: i.body.requireMfa, highAmountMinor: amount(i.body.highAmountMinor),
      criticalAmountMinor: amount(i.body.criticalAmountMinor),
      businessDecisionType: i.body.businessDecisionType
        ? match(i.body.businessDecisionType, /^[a-z][a-z0-9_.-]{2,79}$/, "the decision type") : null,
      enforce: i.body.enforce, reason: reason(i.body.reason, 20),
    });
  }],
];
